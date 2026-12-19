import fs from "node:fs";
import { buildXrayConfig, activeProtos, bridgeProtos, bridgeProviders, tunnelPorts, type BridgeView, type BridgeExtrasX } from "./xray";
import { addEvent, getConfig, getSetting, listForwards, listNodes } from "./store";
import { listExits } from "./proxies";
import { getRouting } from "./routing-store";
import { loadBal, normalizeBalancers, xrayBalancers, xrayObservatory } from "./balancer";
import { loadBridgeViews } from "./bridges";
import { getBridgeMon } from "./bridgemon";
import { getWarpMasqueOutboundConfig } from "./warp";
import { BRIDGE_SOCKS_PORT } from "./routing";
import {
  CONFIG_PATH,
  DIR,
  SERVICE,
  XRAY_BIN,
  foreignPortHolders,
  isLive,
  journal,
  openFirewall,
  serviceInfo,
  sh,
  sleep,
} from "./system";
import {
  CDNS,
  CDN_PORTS,
  PROTO_LABEL,
  CDN_LABEL,
  STATS_API_PORT,
  isHostLike,
  validPort,
  type Cdn,
  type Config,
  type ForwardRow,
  type NodeRow,
  type Proto,
} from "./types";

export interface Msg {
  level: "ok" | "warn" | "error" | "info";
  text: string;
}
export interface ApplyResult {
  ok: boolean;
  msgs: Msg[];
}

type J = Record<string, unknown>;
type OutJ = J & { tag: string };
type Built = J & { inbounds?: J[]; outbounds?: OutJ[]; routing?: J; api?: J };

const CANDIDATE_PATH = `${DIR}/xray.candidate.json`;
const BACKUP_PATH = `${DIR}/xray.json.bak`;
const LEGACY_TMP_PATH = `${CONFIG_PATH}.new`;
const PANEL_JSON = `${DIR}/panel.json`;
const HOT_SNAP_PATH = `${DIR}/hot-state.json`;

const API = `--server=127.0.0.1:${STATS_API_PORT}`;
const ALREADY_RE = /already/i;
const MISSING_RE = /not found|not exist|no such|does not exist|not defined/i;

/** این‌ها هرگز در اعمال زنده دست نمی‌خورند */
const STABLE_IN = new Set(["api", "bridge-socks"]);
const STABLE_OUT = new Set(["block", "exit"]);

function panelPorts(): number[] {
  const out = new Set<number>([22]);
  let fromConf = 0;
  try {
    const j = JSON.parse(fs.readFileSync(PANEL_JSON, "utf8")) as { port?: unknown };
    fromConf = Number(j.port) || 0;
  } catch {
    /* panel.json may not exist */
  }
  if (validPort(fromConf)) {
    out.add(fromConf);
  } else {
    for (const v of [Number(process.env.PANEL_PORT) || 0, Number(process.env.PORT) || 0]) if (v) out.add(v);
  }
  return [...out];
}

const safeUnlink = (p: string) => {
  try {
    fs.unlinkSync(p);
  } catch {
    /* file may not exist */
  }
};

/** JSON پایدار (کلیدها مرتب) برای مقایسه */
function canon(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + canon(o[k])).join(",") + "}";
}

const tagOf = (x: unknown): string => {
  const o = (x && typeof x === "object" ? x : {}) as { tag?: unknown };
  return typeof o.tag === "string" ? o.tag : "";
};

// ───────────── Validate ─────────────

export function validate(cfg: Config, nodes: NodeRow[], fwds: ForwardRow[], bridges?: BridgeView[]): Msg[] {
  const out: Msg[] = [];
  const err = (text: string) => out.push({ level: "error", text });
  const warn = (text: string) => out.push({ level: "warn", text });

  if (cfg.role === "iran") {
    const protos = activeProtos(cfg);
    const seen = new Map<number, string>();
    const reserved = new Map<number, string>();
    for (const n of nodes) if (n.enabled) reserved.set(n.socksPort, `SOCKS لوکیشن «${n.name}»`);
    for (const f of fwds) if (f.enabled) reserved.set(f.localPort, `فوروارد «${f.name}»`);
    for (const p of panelPorts()) reserved.set(p, "پنل مدیریت/SSH");
    reserved.set(STATS_API_PORT, "Xray API (آمار)");
    for (const n of nodes) {
      if (n.enabled && n.socksPort === STATS_API_PORT) err(`پورت SOCKS لوکیشن «${n.name}» با پورت ${STATS_API_PORT} (Xray API) تداخل دارد.`);
    }
    for (const f of fwds) {
      if (f.enabled && f.localPort === STATS_API_PORT) err(`پورت فوروارد «${f.name}» با پورت ${STATS_API_PORT} (Xray API) تداخل دارد.`);
    }

    for (const p of protos) {
      const { port } = cfg.cdn.protocols[p];
      const label = PROTO_LABEL[p];
      if (!validPort(port)) {
        err(`پورت ${label} معتبر نیست.`);
        continue;
      }
      if (seen.has(port)) err(`پورت ${port} هم برای «${seen.get(port)}» و هم برای «${label}» انتخاب شده؛ هر پروتکل پورت جدا می‌خواهد.`);
      seen.set(port, label);
      if (reserved.has(port)) err(`پورت ${port} (${label}) با «${reserved.get(port)}» تداخل دارد.`);
      if (!CDN_PORTS.includes(port)) warn(`پورت ${port} روی CDNها پراکسی نمی‌شود. پورت‌های مجاز: ${CDN_PORTS.join("، ")}.`);
      if (!cfg.cdn.protocols[p].path.startsWith("/")) err(`مسیر ${label} باید با / شروع شود.`);
    }
    for (const c of CDNS) {
      const d = cfg.cdn.providers[c];
      if (protos.length && d.enabled && !d.domain) warn(`دامنه ${CDN_LABEL[c]} خالی است؛ در Bundle خالی می‌رود و بریج نمی‌تواند وصل شود.`);
      for (const v of [d.domain, d.address, d.host, d.sni]) if (v && !isHostLike(v)) err(`مقدار «${v}» برای ${CDN_LABEL[c]} آدرس/دامنه معتبر نیست.`);
    }
    for (const n of nodes) if (n.enabled && !validPort(n.socksPort)) err(`پورت SOCKS لوکیشن «${n.name}» معتبر نیست.`);
    if (protos.length && cfg.cdn.tls.mode === "custom" && (!cfg.cdn.tls.certPath || !cfg.cdn.tls.keyPath)) err("مسیر فایل گواهی و کلید را وارد کنید.");
    if (protos.length && !nodes.some((n) => n.enabled)) warn("هنوز هیچ نود (لوکیشن) فعالی ندارید؛ تانل‌ها بعد از ساخت نود ساخته می‌شوند.");
  } else {
    const list = bridges ?? [];
    if (!list.length) err("اول Bundle را از پنل ایران بگیرید و در همین صفحه وارد کنید.");
    for (const b of list) {
      if (!bridgeProviders(b.cdn).length) err(`بریج «${b.name}»: هیچ CDN فعالی با دامنه یا Address ندارد.`);
      if (!bridgeProtos(b.cdn).length) err(`بریج «${b.name}»: هیچ پروتکلی فعال نیست.`);
      for (const c of CDNS) {
        const d = b.cdn.providers[c];
        for (const v of [d.domain, d.address, d.host, d.sni]) if (v && !isHostLike(v)) err(`بریج «${b.name}»: مقدار «${v}» معتبر نیست.`);
      }
      for (const c of CDNS) {
        const ip = (b.cleanIps?.[c] ?? "").trim();
        if (ip && !isHostLike(ip)) err(`بریج «${b.name}»: آی‌پی تمیز «${ip}» (${CDN_LABEL[c]}) معتبر نیست.`);
      }
    }
  }
  return out;
}

// ───────────── Build ─────────────

async function buildFinal(
  cfg: Config,
  nodes: NodeRow[],
  fwds: ForwardRow[],
  bridgeList: BridgeView[],
): Promise<{ built: Built; off: Map<string, Set<Cdn>> }> {
  let extra: BridgeExtrasX | undefined;
  const off = new Map<string, Set<Cdn>>();
  const keep = new Map<string, Proto>();
  if (cfg.role === "kharej") {
    const rows = await listExits();
    // همه‌ی خروجی‌ها در outbounds می‌مانند تا observatory پایدار بماند.
    const exitsAll = rows.map((e) => ({ id: e.id, socksPort: e.socksPort, enabled: e.enabled }));
    const list = normalizeBalancers((await loadBal()).list, rows);
    const bals = xrayBalancers(list, rows);
    extra = {
      exits: exitsAll,
      routing: await getRouting(),
      activeSocksPort: null,
      balancers: bals,
      observe: xrayObservatory(bals, list),
      warpMasque: await getWarpMasqueOutboundConfig(),
    };
    for (const b of bridgeList) {
      const m = await getBridgeMon(b.id);
      off.set(b.id, new Set(m.cdnOverride));
      const p = m.protoActive && bridgeProtos(b.cdn).includes(m.protoActive) ? m.protoActive : null;
      if (p) keep.set(b.id, p);
    }
  }

  const built = buildXrayConfig(cfg, nodes, fwds, DIR, extra, bridgeList) as Built;
  // HandlerService برای adi/rmi/ado/rmo/adu/rmu و RoutingService برای adrules
  built.api = { tag: "api", services: ["StatsService", "HandlerService", "RoutingService"] };

  if (cfg.role === "kharej" && built.outbounds) {
    built.outbounds = built.outbounds.filter((o) => {
      if (!o.tag.startsWith("out-")) return true;
      // out-<bridgeId>-<cdn>-<proto>
      const parts = o.tag.split("-");
      const bid = parts[1];
      const cdn = parts[2] as Cdn;
      const proto = parts[3] as Proto;
      if (off.get(bid)?.has(cdn)) return false;
      const k = keep.get(bid);
      if (k && proto !== k) return false;
      return true;
    });
  }
  return { built, off };
}

// ───────────── Hot snapshot ─────────────

interface HotSnap {
  role: Config["role"];
  providers?: Record<string, boolean>;
  tls?: { mode: string; certPath: string; keyPath: string };
  bridges?: Record<string, { providers: Record<string, boolean>; off: string[] }>;
}

function snapOf(cfg: Config, bridgeList: BridgeView[], off: Map<string, Set<Cdn>>): HotSnap {
  if (cfg.role === "iran") {
    return {
      role: "iran",
      providers: Object.fromEntries(CDNS.map((c) => [c, !!cfg.cdn.providers[c].enabled])) as Record<string, boolean>,
      tls: { mode: cfg.cdn.tls.mode, certPath: cfg.cdn.tls.certPath, keyPath: cfg.cdn.tls.keyPath },
    };
  }
  const bridges: Record<string, { providers: Record<string, boolean>; off: string[] }> = {};
  for (const b of bridgeList) {
    bridges[b.id] = {
      providers: Object.fromEntries(CDNS.map((c) => [c, !!b.cdn.providers[c].enabled])) as Record<string, boolean>,
      off: [...(off.get(b.id) ?? new Set<Cdn>())].sort(),
    };
  }
  return { role: "kharej", bridges };
}

function readSnap(): HotSnap | null {
  try {
    return JSON.parse(fs.readFileSync(HOT_SNAP_PATH, "utf8")) as HotSnap;
  } catch {
    return null;
  }
}

function writeSnap(s: HotSnap) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(HOT_SNAP_PATH, JSON.stringify(s), { mode: 0o600 });
  } catch {
    /* ignore */
  }
}

/** اگر دلیل ری‌استارت باشد متن برمی‌گردد، وگرنه null */
function restartCause(prev: HotSnap | null, cur: HotSnap): string | null {
  if (!prev) return "وضعیت قبلی موجود نیست";
  if (prev.role !== cur.role) return "نقش سرور عوض شد";
  // همه‌ی تغییرات اینباند/اوتباند/روتینگ از راه API هسته اعمال می‌شوند؛ فقط تغییر
  // Override سوئیچ CDN (سوئیچ خودکار/دستی CDN) مثل قبل ری‌استارت لازم دارد.
  if (cur.role === "kharej") {
    const a = prev.bridges ?? {};
    const b = cur.bridges ?? {};
    for (const k of Object.keys(b)) {
      if (a[k] && JSON.stringify(a[k].off) !== JSON.stringify(b[k].off)) return `CDN بریج «${k}» عوض شد`;
    }
  }
  return null;
}

function runningRole(): Config["role"] | null {
  try {
    const j = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as { inbounds?: { tag?: string }[] };
    const tags = (j.inbounds ?? []).map((i) => i?.tag ?? "");
    if (tags.includes("bridge-socks")) return "kharej";
    if (tags.some((t) => t.startsWith("tunnel-")) || tags.some((t) => t.startsWith("loc-")) || tags.includes("api")) return "iran";
    return null;
  } catch {
    return null;
  }
}

// ───────────── Hot apply (API زنده) ─────────────

interface Diff {
  add: J[];
  chg: J[];
  del: string[];
}

function diffList(curList: unknown[], desList: unknown[], skip: (t: string) => boolean): Diff {
  const c = new Map<string, J>();
  for (const x of curList) {
    const t = tagOf(x);
    if (t && !skip(t)) c.set(t, x as J);
  }
  const d = new Map<string, J>();
  for (const x of desList) {
    const t = tagOf(x);
    if (t && !skip(t)) d.set(t, x as J);
  }
  const add: J[] = [];
  const chg: J[] = [];
  const del: string[] = [];
  for (const [t, x] of d) {
    const o = c.get(t);
    if (!o) add.push(x);
    else if (canon(x) !== canon(o)) chg.push(x);
  }
  for (const t of c.keys()) if (!d.has(t)) del.push(t);
  return { add, chg, del };
}

async function addMany(kind: "adi" | "ado", items: J[]): Promise<{ ok: boolean; log: string }> {
  if (!items.length) return { ok: true, log: "" };
  const f = `${DIR}/hot-${kind}.json`;
  const payload = kind === "adi" ? { inbounds: items } : { outbounds: items };
  fs.writeFileSync(f, JSON.stringify(payload), { mode: 0o600 });
  const r = await sh(`${XRAY_BIN} api ${kind} ${API} "${f}" 2>&1`, 15000);
  safeUnlink(f);
  const out = (r.stdout + r.stderr).trim();
  if (r.code !== 0 && !ALREADY_RE.test(out)) return { ok: false, log: `${kind}: ${out.slice(0, 300)}` };
  return { ok: true, log: "" };
}

async function delMany(kind: "rmi" | "rmo", tags: string[]): Promise<{ ok: boolean; log: string }> {
  if (!tags.length) return { ok: true, log: "" };
  const args = tags.map((t) => `"${t}"`).join(" ");
  const r = await sh(`${XRAY_BIN} api ${kind} ${API} ${args} 2>&1`, 15000);
  const out = (r.stdout + r.stderr).trim();
  if (r.code !== 0 && !MISSING_RE.test(out)) return { ok: false, log: `${kind}: ${out.slice(0, 300)}` };
  return { ok: true, log: "" };
}

/**
 * Xray `api adu` expects a complete inbound config (protocol/listen/port/settings).
 * A bare tag+clients object fails to build while the CLI still exits 0, so the
 * payload is built from the desired tunnel inbound and the reported count is checked.
 */
async function addUsers(inbound: J, clients: J[]): Promise<{ ok: boolean; log: string }> {
  if (!clients.length) return { ok: true, log: "" };
  const tag = tagOf(inbound);
  const f = `${DIR}/hot-adu.json`;
  const settings = (inbound.settings && typeof inbound.settings === "object" ? inbound.settings : {}) as J;
  const payload = { inbounds: [{ ...inbound, settings: { ...settings, clients } }] };
  fs.writeFileSync(f, JSON.stringify(payload), { mode: 0o600 });
  const r = await sh(`${XRAY_BIN} api adu ${API} "${f}" 2>&1`, 15000);
  safeUnlink(f);
  const out = (r.stdout + r.stderr).trim();
  if (r.code !== 0 && !ALREADY_RE.test(out)) return { ok: false, log: `adu: ${out.slice(0, 300)}` };
  const m = /Added\s+(\d+)\s+user\(s\)\s+in total/i.exec(out);
  if (!m || Number(m[1]) < clients.length) {
    return { ok: false, log: `adu: افزودن کاربران به ${tag} ناموفق بود (${out.slice(-300)})` };
  }
  return { ok: true, log: "" };
}

async function removeUsers(tag: string, emails: string[]): Promise<{ ok: boolean; log: string }> {
  if (!emails.length) return { ok: true, log: "" };
  const args = emails.map((e) => `"${e}"`).join(" ");
  const r = await sh(`${XRAY_BIN} api rmu ${API} -tag="${tag}" ${args} 2>&1`, 15000);
  const out = (r.stdout + r.stderr).trim();
  if (r.code !== 0 && !MISSING_RE.test(out)) return { ok: false, log: `rmu: ${out.slice(0, 300)}` };
  return { ok: true, log: "" };
}

function stripClients(inbound: J): J {
  const s = inbound.settings;
  if (!s || typeof s !== "object") return inbound;
  return { ...inbound, settings: { ...(s as J), clients: [] } };
}

function diffClients(curInbound: J, desInbound: J): { add: J[]; remove: string[] } {
  const curS = (curInbound.settings ?? {}) as { clients?: J[] };
  const desS = (desInbound.settings ?? {}) as { clients?: J[] };
  const c = new Map<string, J>();
  for (const cl of curS.clients ?? []) {
    const e = String((cl as { email?: unknown }).email ?? "");
    if (e) c.set(e, cl as J);
  }
  const d = new Map<string, J>();
  for (const cl of desS.clients ?? []) {
    const e = String((cl as { email?: unknown }).email ?? "");
    if (e) d.set(e, cl as J);
  }
  const add: J[] = [];
  const remove: string[] = [];
  for (const [e, cl] of d) {
    const o = c.get(e);
    if (!o) add.push(cl);
    else if (canon(o) !== canon(cl)) {
      remove.push(e);
      add.push(cl);
    }
  }
  for (const e of c.keys()) if (!d.has(e)) remove.push(e);
  return { add, remove };
}

interface RoutingSync {
  ok: boolean;
  log: string;
  changed: boolean;
  balancersChanged: boolean;
}

async function syncRouting(built: Built, cur: Built): Promise<RoutingSync> {
  const want = (built.routing ?? {}) as J;
  const have = (cur.routing ?? {}) as J;
  if (canon(want) === canon(have)) {
    return { ok: true, log: "", changed: false, balancersChanged: false };
  }

  const balancersChanged = canon(want.balancers ?? []) !== canon(have.balancers ?? []);

  // adrules کل RoutingConfig (rules + balancers) را جایگزین می‌کند؛ نیازی به bi نیست.
  const f = `${DIR}/hot-routing.json`;
  fs.writeFileSync(f, JSON.stringify({ routing: want }), { mode: 0o600 });
  const r = await sh(`${XRAY_BIN} api adrules ${API} "${f}" 2>&1`, 15000);
  safeUnlink(f);
  const out = (r.stdout + r.stderr).trim();
  if (r.code !== 0) {
    return { ok: false, log: `adrules: ${out.slice(0, 300)}`, changed: false, balancersChanged };
  }
  return { ok: true, log: "", changed: true, balancersChanged };
}

interface HotResult {
  ok: boolean;
  log: string;
  changed: boolean;
  balancersChanged: boolean;
}

/**
 * اعمال زنده‌ی تفاوت کانفیگ فعلی (در حال اجرا) با کانفیگ مطلوب، فقط با API خود Xray.
 */
async function hotApplyBuilt(built: Built, cur: Built): Promise<HotResult> {
  const desSvc = ((built.api as { services?: string[] })?.services ?? []) as string[];
  const curSvc = ((cur.api as { services?: string[] })?.services ?? []) as string[];
  if (desSvc.some((s) => !curSvc.includes(s))) {
    return { ok: false, log: "سرویس‌های API در هسته‌ی در حال اجرا فعال نیستند", changed: false, balancersChanged: false };
  }

  // observatory/burstObservatory فقط در فایل کانفیگ است و API برایش نیست
  if (
    canon(built.observatory ?? null) !== canon(cur.observatory ?? null) ||
    canon(built.burstObservatory ?? null) !== canon(cur.burstObservatory ?? null)
  ) {
    return { ok: false, log: "observatory: تنظیمات observatory بالانسر تغییر کرده؛ ری‌استارت لازم است", changed: false, balancersChanged: false };
  }

  // اینباندهای tunnel-* که فقط clients‌شان عوض شده: با adu/rmu (بدون remove/add اینباند)
  const curInbounds = (cur.inbounds ?? []) as J[];
  const desInbounds = (built.inbounds ?? []) as J[];
  const curInMap = new Map<string, J>();
  for (const x of curInbounds) {
    const t = tagOf(x);
    if (t) curInMap.set(t, x);
  }
  const desInMap = new Map<string, J>();
  for (const x of desInbounds) {
    const t = tagOf(x);
    if (t) desInMap.set(t, x);
  }

  const clientOps: { tag: string; inbound: J; add: J[]; remove: string[] }[] = [];
  const skipFromDiff = new Set<string>();
  for (const [t, des] of desInMap) {
    if (!t.startsWith("tunnel-")) continue;
    const curI = curInMap.get(t);
    if (!curI) continue;
    if (canon(stripClients(des)) !== canon(stripClients(curI))) continue;
    const d = diffClients(curI, des);
    if (d.add.length || d.remove.length) clientOps.push({ tag: t, inbound: des, ...d });
    skipFromDiff.add(t);
  }

  const inD = diffList(curInbounds, desInbounds, (t) => STABLE_IN.has(t) || skipFromDiff.has(t));
  const outD = diffList(cur.outbounds ?? [], built.outbounds ?? [], (t) => STABLE_OUT.has(t));

  const changed =
    clientOps.length > 0 ||
    inD.chg.length + inD.add.length + inD.del.length + outD.chg.length + outD.add.length + outD.del.length > 0;

  for (const co of clientOps) {
    if (co.remove.length) {
      const r = await removeUsers(co.tag, co.remove);
      if (!r.ok) return { ok: false, log: r.log, changed, balancersChanged: false };
    }
    if (co.add.length) {
      const r = await addUsers(co.inbound, co.add);
      if (!r.ok) return { ok: false, log: r.log, changed, balancersChanged: false };
    }
  }

  const rInDel = await delMany("rmi", [...inD.chg.map(tagOf), ...inD.del]);
  if (!rInDel.ok) return { ...rInDel, changed, balancersChanged: false };
  const rOutDel = await delMany("rmo", [...outD.chg.map(tagOf), ...outD.del]);
  if (!rOutDel.ok) return { ...rOutDel, changed, balancersChanged: false };

  const rInAdd = await addMany("adi", [...inD.add, ...inD.chg]);
  if (!rInAdd.ok) return { ...rInAdd, changed, balancersChanged: false };
  const rOutAdd = await addMany("ado", [...outD.add, ...outD.chg]);
  if (!rOutAdd.ok) return { ...rOutAdd, changed, balancersChanged: false };

  const rRouting = await syncRouting(built, cur);
  if (!rRouting.ok) return { ok: false, log: rRouting.log, changed, balancersChanged: rRouting.balancersChanged };

  return { ok: true, log: "", changed: changed || rRouting.changed, balancersChanged: rRouting.balancersChanged };
}

// ───────────── Apply ─────────────

const L = globalThis as typeof globalThis & { __winnetApplyLock?: Promise<void> };

async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = L.__winnetApplyLock ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  L.__winnetApplyLock = prev.then(() => next);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

export async function applyConfig(opts?: { forceRestart?: boolean }): Promise<ApplyResult> {
  return withLock(() => applyInner(opts));
}

async function applyInner(opts?: { forceRestart?: boolean }): Promise<ApplyResult> {
  const msgs: Msg[] = [];
  const cfg = await getConfig();
  const [nodes, fwds] = await Promise.all([listNodes(), listForwards()]);
  const bridgeList = cfg.role === "kharej" ? await loadBridgeViews(cfg) : [];

  const problems = validate(cfg, nodes, fwds, bridgeList);
  msgs.push(...problems);
  if (problems.some((p) => p.level === "error")) {
    await addEvent("error", "apply", "اعمال تنظیمات رد شد: " + problems.filter((p) => p.level === "error").map((p) => p.text).join(" | "));
    return { ok: false, msgs };
  }

  if (cfg.role === "iran" && !activeProtos(cfg).length) {
    safeUnlink(CANDIDATE_PATH);
    if (isLive()) await sh(`systemctl stop ${SERVICE} >/dev/null 2>&1; systemctl disable ${SERVICE} >/dev/null 2>&1; true`);
    msgs.push({ level: "info", text: "هیچ پروتکلی روشن نیست؛ تانل CDN غیرفعال و سرویس Xray متوقف شد." });
    await addEvent("info", "apply", "تانل CDN غیرفعال شد (هیچ پروتکلی روشن نیست)");
    return { ok: true, msgs };
  }

  const { built, off } = await buildFinal(cfg, nodes, fwds, bridgeList);
  const builtText = JSON.stringify(built, null, 2);

  if (!isLive()) {
    msgs.push({ level: "info", text: "Xray روی این ماشین نصب نیست (حالت پیش‌نمایش). کانفیگ ساخته و بررسی شد ولی اجرا نشد." });
    await addEvent("info", "apply", "اعمال در حالت پیش‌نمایش (بدون Xray)");
    return { ok: true, msgs };
  }

  fs.mkdirSync(DIR, { recursive: true });
  safeUnlink(LEGACY_TMP_PATH);
  safeUnlink(CANDIDATE_PATH);
  fs.writeFileSync(CANDIDATE_PATH, builtText, { mode: 0o600 });

  const test = await sh(`${XRAY_BIN} run -test -c "${CANDIDATE_PATH}" 2>&1`, 30000);
  if (test.code !== 0) {
    safeUnlink(CANDIDATE_PATH);
    const tail = (test.stdout + test.stderr).trim().split("\n").slice(-8).join("\n");
    msgs.push({ level: "error", text: "Xray کانفیگ را نپذیرفت؛ تغییری روی سرویس فعلی اعمال نشد:\n" + tail });
    await addEvent("error", "apply", "کانفیگ نامعتبر: " + tail);
    return { ok: false, msgs };
  }

  const info = await serviceInfo();
  const wanted = [
    ...(cfg.role === "iran" ? tunnelPorts(cfg).map((t) => t.port) : []),
    ...(cfg.role === "iran" ? nodes.filter((n) => n.enabled).map((n) => n.socksPort) : []),
    ...(cfg.role === "iran" ? fwds.filter((f) => f.enabled).map((f) => f.localPort) : []),
    ...(cfg.role === "kharej" ? [BRIDGE_SOCKS_PORT] : []),
    STATS_API_PORT,
  ];
  const holders = await foreignPortHolders(wanted, info.pid);
  const clash = Object.entries(holders);
  if (clash.length) {
    safeUnlink(CANDIDATE_PATH);
    msgs.push({
      level: "error",
      text: "این پورت‌ها توسط برنامه‌ی دیگری گرفته شده‌اند:\n" + clash.map(([p, who]) => `${p} ← ${who}`).join("\n") + "\nپورت دیگری انتخاب کنید.",
    });
    await addEvent("error", "apply", "تداخل پورت: " + clash.map(([p, w]) => `${p}(${w})`).join(" "));
    return { ok: false, msgs };
  }

  // ───── تصمیم: اعمال زنده یا ری‌استارت ─────

  const snap = snapOf(cfg, bridgeList, off);
  const prev = readSnap();

  let cause: string | null = null;
  if (opts?.forceRestart) cause = "درخواست ری‌استارت دستی";
  else if (!info.active) cause = "سرویس Xray بالا نیست";
  else if (!fs.existsSync(CONFIG_PATH)) cause = "کانفیگ در حال اجرا موجود نیست";
  else if (runningRole() !== cfg.role) cause = "نقش سرور عوض شد";
  else cause = restartCause(prev, snap);

  if (!cause) {
    let cur: Built;
    try {
      cur = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as Built;
    } catch {
      cur = {};
    }
    const hot = await hotApplyBuilt(built, cur);
    if (hot.ok) {
      fs.renameSync(CANDIDATE_PATH, CONFIG_PATH);
      writeSnap(snap);
      if (hot.balancersChanged) {
        try {
          const m = await import("./exitmon");
          await m.reassertOverrides();
        } catch {
          /* ignore */
        }
      }
      if (cfg.role === "iran") {
        await openFirewall(wanted.filter((p) => p !== STATS_API_PORT && !nodes.some((n) => n.socksPort === p)));
      }
      if (hot.changed) {
        msgs.push({ level: "ok", text: "تنظیمات به‌صورت زنده از طریق API اعمال شد؛ Xray ری‌استارت نشد." });
      } else {
        msgs.push({ level: "info", text: "تغییری برای اعمال نبود." });
      }
      return { ok: true, msgs };
    }
    if (/observatory/i.test(hot.log)) {
      // تغییر observatory فقط با ری‌استارت قابل اعمال است؛ این حالت گذرا/داخلی است
      // و به‌جای هشدار زشت، بی‌صدا ری‌استارت می‌شود.
    } else {
      msgs.push({ level: "warn", text: "اعمال زنده ناموفق بود؛ به ری‌استارت کامل برمی‌گردم. " + hot.log });
      await addEvent("warn", "apply", "اعمال زنده ناموفق بود: " + hot.log.slice(0, 300));
    }
  }

  // ───── ری‌استارت ─────

  const hadOld = fs.existsSync(CONFIG_PATH);
  if (hadOld) fs.copyFileSync(CONFIG_PATH, BACKUP_PATH);
  fs.renameSync(CANDIDATE_PATH, CONFIG_PATH);

  await sh(`systemctl enable ${SERVICE} >/dev/null 2>&1; systemctl restart ${SERVICE}`);
  await sleep(1500);
  const after = await serviceInfo();

  if (!after.active) {
    const log = (await journal(15)).split("\n").slice(-8).join("\n");
    msgs.push({ level: "error", text: "سرویس Xray بالا نیامد:\n" + log });
    if (hadOld && fs.existsSync(BACKUP_PATH)) {
      fs.copyFileSync(BACKUP_PATH, CONFIG_PATH);
      await sh(`systemctl restart ${SERVICE}`);
      msgs.push({ level: "warn", text: "به کانفیگ قبلی برگشتم." });
    }
    await addEvent("error", "apply", "ری‌استارت Xray ناموفق بود");
    return { ok: false, msgs };
  }

  writeSnap(snap);

  if (cfg.role === "iran") await openFirewall(wanted.filter((p) => p !== STATS_API_PORT && !nodes.some((n) => n.socksPort === p)));
  msgs.push({ level: "ok", text: `Xray با کانفیگ جدید اجرا شد${cause ? ` (${cause})` : ""}.` });
  if (cfg.role === "iran") {
    msgs.push({ level: "info", text: `${nodes.filter((n) => n.enabled).length} لوکیشن و ${tunnelPorts(cfg).length} پورت تانل فعال است.` });
  } else {
    const paths = bridgeList.reduce((a, b) => a + bridgeProviders(b.cdn).length * bridgeProtos(b.cdn).length, 0);
    msgs.push({ level: "info", text: `${bridgeList.length} بریج با ${paths} مسیر به پورتال وصل می‌شود.` });
  }
  return { ok: true, msgs };
}

/** سازگاری: اعمال تنظیمات بریج‌ها (از طریق applyConfig). */
export async function hotApplyBridges(): Promise<boolean> {
  const r = await applyConfig();
  return r.ok;
}

/**
 * همان کانفیگی که applyConfig می‌سازد (با خروجی‌ها و روتینگ بریج) را بدون دست
 * زدن به فایل‌ها یا هسته برمی‌گرداند؛ برای پیش‌نمایش «کانفیگ تولیدشده».
 */
export async function buildConfigPreview(): Promise<{ cfg: Config; text: string }> {
  const cfg = await getConfig();
  const [nodes, fwds] = await Promise.all([listNodes(), listForwards()]);
  const bridgeList = cfg.role === "kharej" ? await loadBridgeViews(cfg) : [];
  const { built } = await buildFinal(cfg, nodes, fwds, bridgeList);
  return { cfg, text: JSON.stringify(built, null, 2) };
}

export { getSetting };
