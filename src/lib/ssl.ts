import { X509Certificate, randomBytes, randomInt } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import { getConfig, listForwards, listNodes } from "@/lib/store";
import { DIR, SERVICE, listeners, openFirewall, sh, sleep } from "@/lib/system";
import { PROTOS, isHostLike, validPort } from "@/lib/types";

export const PANEL_SERVICE = "winnet-panel";
export const CERT_DIR = `${DIR}/cert`;
export const CERT_FILE = `${CERT_DIR}/fullchain.pem`;
export const KEY_FILE = `${CERT_DIR}/key.pem`;
export const CONF_FILE = `${DIR}/panel.json`;
export const PATH_RE = /^[A-Za-z0-9]{6,64}$/;

const ACME_HOME = process.env.ACME_HOME || "/root/.acme.sh";
const ACME = `${ACME_HOME}/acme.sh`;
const ENV = `export HOME=/root LE_WORKING_DIR="${ACME_HOME}"; `;
const RESERVED_PORTS = [22, 80, 2053, 2083, 2087, 2096, 10085];

export interface PanelConf {
  port: number;
  path: string;
  host: string;
}

export interface SslInfo {
  host: string;
  port: number;
  path: string;
  url: string;
  isIp: boolean;
  hasCert: boolean;
  matchesHost: boolean;
  names: string[];
  issuer: string;
  validFrom: string;
  validTo: string;
  hoursLeft: number;
  shortLived: boolean;
  acmeInstalled: boolean;
}

export type SslRes = { ok: boolean; error?: string; log?: string };
export type PanelSaveRes = SslRes & { url?: string; port?: number; path?: string };

// ───────────── panel.json ─────────────

export function getPanelConf(): PanelConf {
  const d: PanelConf = { port: 8088, path: "", host: "" };
  try {
    const j = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ CONF_FILE, "utf8"));
    const port = Number(j.port);
    const path = String(j.path ?? "");
    return {
      port: validPort(port) ? port : d.port,
      path: PATH_RE.test(path) ? path : "",
      host: String(j.host ?? "").trim(),
    };
  } catch {
    return d;
  }
}

function writePanelConf(c: PanelConf) {
  fs.mkdirSync(/*turbopackIgnore: true*/ DIR, { recursive: true });
  const tmp = `${CONF_FILE}.tmp`;
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(c, null, 2), { mode: 0o600 });
  fs.renameSync(/*turbopackIgnore: true*/ tmp, /*turbopackIgnore: true*/ CONF_FILE);
}

export function panelUrl(c: PanelConf = getPanelConf()): string {
  const h = net.isIPv6(c.host) ? `[${c.host}]` : c.host || "SERVER-IP";
  return `https://${h}:${c.port}${c.path ? `/${c.path}` : ""}`;
}

export function randomPath(len = 12): string {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const buf = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += chars[buf[i] % chars.length];
  return out;
}

function scheduleRestart() {
  void sh(`setsid bash -c 'sleep 2; systemctl restart ${PANEL_SERVICE}' >/dev/null 2>&1 </dev/null &`, 5000);
}

// ───────────── path / port ─────────────

/** ورودی خالی = پچ تصادفی. */
export function savePanelPath(path: string): PanelSaveRes {
  let p = String(path ?? "").trim();
  if (!p) p = randomPath(12);
  if (!PATH_RE.test(p)) return { ok: false, error: "پچ باید ۶ تا ۶۴ حرف انگلیسی یا عدد باشد (بدون / و کاراکتر خاص)." };
  const c = getPanelConf();
  c.path = p;
  writePanelConf(c);
  return { ok: true, url: panelUrl(c), path: p };
}

interface PortCtx {
  current: number;
  nodes: { socksPort: number }[];
  fwds: { localPort: number }[];
  tunnel: number[];
  held: Map<number, string>;
}

async function portCtx(): Promise<PortCtx> {
  const [cfg, nodes, fwds, ls] = await Promise.all([getConfig(), listNodes(), listForwards(), listeners()]);
  const held = new Map<number, string>();
  for (const l of ls) held.set(l.port, l.proc);
  return {
    current: getPanelConf().port,
    nodes,
    fwds,
    tunnel: PROTOS.filter((x) => cfg.cdn.protocols[x].enabled).map((x) => cfg.cdn.protocols[x].port),
    held,
  };
}

function portConflict(p: number, x: PortCtx): string | null {
  if (RESERVED_PORTS.includes(p)) return `پورت ${p} رزرو است و قابل استفاده نیست.`;
  if (x.nodes.some((n) => n.socksPort === p)) return `پورت ${p} پورت SOCKS یکی از لوکیشن‌هاست.`;
  if (x.fwds.some((f) => f.localPort === p)) return `پورت ${p} فوروارد شده است.`;
  if (x.tunnel.includes(p)) return `پورت ${p} پورت تانل است.`;
  const holder = x.held.get(p);
  if (holder) return `پورت ${p} توسط «${holder}» اشغال است.`;
  return null;
}

function pickRandomPort(x: PortCtx): number | null {
  for (let i = 0; i < 200; i++) {
    const p = randomInt(20000, 60001);
    if (p !== x.current && !portConflict(p, x)) return p;
  }
  return null;
}

/** ورودی خالی یا 0 = پورت تصادفی بین 20000 و 60000. */
export async function savePanelPort(port: number | string): Promise<PanelSaveRes> {
  const raw = String(port ?? "").trim();
  const c = getPanelConf();
  const x = await portCtx();

  let p: number;
  if (raw === "" || raw === "0") {
    const r = pickRandomPort(x);
    if (r === null) return { ok: false, error: "پورت آزاد تصادفی پیدا نشد. یک پورت دستی وارد کنید." };
    p = r;
  } else {
    p = Number(raw);
    if (!validPort(p)) return { ok: false, error: "پورت باید عددی بین ۱ تا ۶۵۵۳۵ باشد." };
    if (p === c.port) return { ok: true, url: panelUrl(c), port: p, path: c.path };
    const why = portConflict(p, x);
    if (why) return { ok: false, error: why };
  }

  await openFirewall([p]);
  const old = c.port;
  c.port = p;
  writePanelConf(c);
  await sh(`command -v ufw >/dev/null && ufw delete allow ${old}/tcp >/dev/null 2>&1; true`);
  scheduleRestart();
  return { ok: true, url: panelUrl(c), port: p, path: c.path };
}

// ───────────── certificate info ─────────────

export async function getSslInfo(): Promise<SslInfo> {
  const c = getPanelConf();
  const info: SslInfo = {
    host: c.host,
    port: c.port,
    path: c.path,
    url: panelUrl(c),
    isIp: net.isIP(c.host) > 0,
    hasCert: false,
    matchesHost: false,
    names: [],
    issuer: "",
    validFrom: "",
    validTo: "",
    hoursLeft: 0,
    shortLived: false,
    acmeInstalled: fs.existsSync(/*turbopackIgnore: true*/ ACME),
  };
  try {
    const x = new X509Certificate(fs.readFileSync(/*turbopackIgnore: true*/ CERT_FILE));
    const from = new Date(x.validFrom);
    const to = new Date(x.validTo);
    info.hasCert = true;
    info.names = (x.subjectAltName || "")
      .split(",")
      .map((s) => s.trim().replace(/^DNS:/, "").replace(/^IP Address:/, ""))
      .filter(Boolean);
    info.issuer = (x.issuer.match(/(?:^|\n)O=([^\n]+)/)?.[1] ?? x.issuer.replace(/\n/g, ", ")).trim();
    info.validFrom = from.toISOString();
    info.validTo = to.toISOString();
    info.hoursLeft = Math.floor((to.getTime() - Date.now()) / 3600000);
    info.shortLived = to.getTime() - from.getTime() < 10 * 86400000;
    if (c.host) info.matchesHost = net.isIP(c.host) ? !!x.checkIP(c.host) : !!x.checkHost(c.host);
  } catch {
    // no certificate yet
  }
  return info;
}

// ───────────── issue / renew ─────────────

function tail(s: string, n = 14): string {
  return s
    .replace(/\x1b\[[0-9;]*m/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter(Boolean)
    .slice(-n)
    .join("\n");
}

function privateIp(h: string): boolean {
  if (net.isIPv4(h)) {
    const [a, b] = h.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
  }
  if (net.isIPv6(h)) return h === "::1" || /^f[cd]/i.test(h) || /^fe80/i.test(h);
  return false;
}

export async function issueSsl(hostRaw: string): Promise<SslRes> {
  const host = String(hostRaw ?? "").trim().toLowerCase();
  if (!host || !/^[a-z0-9.:-]+$/.test(host) || (!net.isIP(host) && !isHostLike(host))) return { ok: false, error: "آی‌پی یا دامنه معتبر نیست." };
  if (host === "localhost" || privateIp(host)) return { ok: false, error: "گواهی برای آی‌پی خصوصی یا localhost صادر نمی‌شود. آی‌پی عمومی سرور یا دامنه را وارد کنید." };
  if (process.platform !== "linux" || !fs.existsSync(/*turbopackIgnore: true*/ "/run/systemd/system")) return { ok: false, error: "صدور گواهی فقط روی سرور Linux انجام می‌شود." };

  const isIp = net.isIP(host) > 0;
  const prev = getPanelConf().host;
  let log = "";
  let xrayStopped = false;

  try {
    fs.mkdirSync(/*turbopackIgnore: true*/ CERT_DIR, { recursive: true, mode: 0o700 });

    if ((await sh("command -v socat >/dev/null 2>&1")).code !== 0) {
      await sh("DEBIAN_FRONTEND=noninteractive apt-get install -y socat >/dev/null 2>&1", 180000);
    }
    if (!fs.existsSync(/*turbopackIgnore: true*/ ACME)) {
      await sh(`${ENV} curl -fsSL https://get.acme.sh | sh -s email=admin@${isIp ? "example.com" : host} >/dev/null 2>&1`, 180000);
    }
    if (!fs.existsSync(/*turbopackIgnore: true*/ ACME)) return { ok: false, error: "نصب acme.sh ناموفق بود. اتصال سرور به اینترنت را بررسی کنید." };
    await sh(`${ENV} crontab -l 2>/dev/null | grep -q acme.sh || "${ACME}" --install-cronjob >/dev/null 2>&1; true`);

    // Port 80 must be free for the HTTP-01 challenge.
    const holder = (await listeners()).find((l) => l.port === 80 && l.proto.startsWith("tcp"));
    let hooks = "";
    if (holder) {
      if (holder.proc === "xray") {
        await sh(`systemctl stop ${SERVICE}`);
        xrayStopped = true;
        await sleep(800);
        hooks = ` --pre-hook "systemctl stop ${SERVICE}" --post-hook "systemctl start ${SERVICE}"`;
      } else {
        return { ok: false, error: `پورت ۸۰ توسط «${holder.proc}» اشغال است. آن را متوقف کنید و دوباره تلاش کنید.` };
      }
    }
    await sh("command -v ufw >/dev/null && ufw allow 80/tcp >/dev/null 2>&1; true");

    const prof = isIp ? " --certificate-profile shortlived --days 3" : "";
    const issue = await sh(`${ENV} "${ACME}" --issue --server letsencrypt -d ${host} --standalone --keylength ec-256${prof}${hooks} --force 2>&1`, 240000);
    log = tail(issue.stdout + issue.stderr);
    if (issue.code !== 0) return { ok: false, error: "صدور گواهی ناموفق بود.", log };

    const inst = await sh(
      `${ENV} "${ACME}" --install-cert --ecc -d ${host} --fullchain-file "${CERT_FILE}" --key-file "${KEY_FILE}" --reloadcmd "chmod 600 ${KEY_FILE}" 2>&1`,
      60000,
    );
    log = tail(inst.stdout + inst.stderr);
    if (inst.code !== 0) return { ok: false, error: "نصب گواهی ناموفق بود.", log };

    const c = getPanelConf();
    c.host = host;
    writePanelConf(c);

    if (prev && prev !== host && /^[a-z0-9.:-]+$/.test(prev)) {
      await sh(`${ENV} "${ACME}" --remove --ecc -d ${prev} >/dev/null 2>&1; true`);
    }
    return { ok: true, log };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "خطای ناشناخته", log };
  } finally {
    if (xrayStopped) await sh(`systemctl start ${SERVICE}`);
  }
}
