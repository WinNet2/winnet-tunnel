import { randomUUID } from "node:crypto";
import { pool } from "@/db";
import { deleteSetting, getBridge, getSetting, setSetting, type BridgeRow } from "./store";
import { probeProtoEndpoint } from "./netmon";
import { CDNS, PROTOS, isHostLike, type Cdn, type DomainSet, type Proto } from "./types";

export interface CleanIp {
  ip: string;
  cdn: Cdn;
  proto: Proto;
  latencyMs: number | null;
  code: number | null;
  okAt: number;
}

export interface CleanProtocolResult {
  latencyMs: number | null;
  code: number | null;
}

/** یک آی‌پی یکتا با نتیجه‌ی همه‌ی پروتکل‌های اسکن‌شده. */
export interface CleanIpSummary {
  ip: string;
  cdn: Cdn;
  /** بدترین (بیشترین) پینگ بین پروتکل‌های موفق؛ برای مرتب‌سازی و سقف پینگ. */
  latencyMs: number | null;
  code: number | null;
  okAt: number;
  protocols: Partial<Record<Proto, CleanProtocolResult>>;
}

/** وضعیت آی‌پی تمیز یک بریج: ورودی دستی و آی‌پی فعال مستقل برای هر CDN. */
export interface BridgeCleanState {
  /** کادر دستی جدا برای هر CDN؛ خالی یعنی انتخاب خودکار از لیست همان CDN. */
  manualIps: Record<Cdn, string>;
  /** سوئیچ خودکار مشترک همه‌ی CDNها. */
  auto: boolean;
  /** آی‌پی فعال هر CDN فقط از آی‌پی‌های همان CDN انتخاب می‌شود. */
  cdns: Record<Cdn, { activeIp: string }>;
}

/** بازه‌های IPv4 کلودفلر (https://www.cloudflare.com/ips-v4). */
const CF_RANGES = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];

/** بازه‌های IPv4 آروان‌کلود (https://www.arvancloud.ir/fa/ips.txt). */
const ARVAN_RANGES = [
  "185.143.232.0/22",
  "188.229.116.16/30",
  "94.101.182.0/27",
  "2.144.3.128/28",
  "37.32.16.0/27",
  "37.32.17.0/27",
  "37.32.18.0/27",
  "37.32.19.0/27",
  "185.215.232.0/22",
  "178.131.120.48/28",
  "94.101.183.0/28",
  "78.157.36.112/28",
  "95.38.61.80/28",
  "193.24.119.0/29",
];

function ipToInt(ip: string): number {
  const p = ip.split(".").map(Number);
  return (((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]) >>> 0;
}

function intToIp(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

function sampleFrom(ranges: string[], count: number): string[] {
  const out = new Set<string>();
  let guard = 0;
  while (out.size < count && guard < count * 25) {
    const range = ranges[Math.floor(Math.random() * ranges.length)];
    const [base, bitsStr] = range.split("/");
    const bits = Number(bitsStr);
    const start = ipToInt(base) >>> 0;
    const size = 2 ** (32 - bits);
    const usable = Math.max(1, size - 2);
    const offset = 1 + Math.floor(Math.random() * usable);
    out.add(intToIp((start + offset) >>> 0));
    guard++;
  }
  return [...out];
}

function sampleCandidates(cdns: Cdn[], count: number): { ip: string; cdn: Cdn }[] {
  const out = new Map<string, { ip: string; cdn: Cdn }>();
  const per = Math.max(1, Math.ceil(count / Math.max(1, cdns.length)));
  for (const cdn of cdns) {
    const ranges = cdn === "cloudflare" ? CF_RANGES : ARVAN_RANGES;
    for (const ip of sampleFrom(ranges, per)) {
      if (!out.has(ip)) out.set(ip, { ip, cdn });
    }
  }
  return [...out.values()].slice(0, Math.max(count, per * cdns.length));
}

function cleanIpString(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  return s && isHostLike(s) ? s : "";
}

// ───── انتخاب آی‌پی تمیز روی بریج: دستی مشترک + فعال مستقل برای هر CDN ─────

const STATE_KEY = (bridgeId: string) => `cipstate:${bridgeId}`;
const LEGACY_KEY = (bridgeId: string) => `cip:${bridgeId}`;

function emptyCleanState(): BridgeCleanState {
  return {
    manualIps: { cloudflare: "", arvan: "" },
    auto: false,
    cdns: { cloudflare: { activeIp: "" }, arvan: { activeIp: "" } },
  };
}

function cleanStateFrom(raw: unknown): BridgeCleanState {
  const out = emptyCleanState();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const o = raw as Record<string, unknown>;
  out.auto = o.auto === true;
  const manual = o.manualIps && typeof o.manualIps === "object" && !Array.isArray(o.manualIps)
    ? (o.manualIps as Record<string, unknown>)
    : null;
  if (manual) for (const c of CDNS) out.manualIps[c] = cleanIpString(manual[c]);
  const cdns = o.cdns && typeof o.cdns === "object" && !Array.isArray(o.cdns) ? (o.cdns as Record<string, unknown>) : null;
  if (cdns) {
    for (const c of CDNS) {
      const sub = cdns[c] && typeof cdns[c] === "object" ? (cdns[c] as Record<string, unknown>) : {};
      out.cdns[c].activeIp = cleanIpString(sub.activeIp);
    }
  }
  return out;
}

export async function getBridgeCleanState(bridgeId: string): Promise<BridgeCleanState> {
  const raw = await getSetting<unknown>(STATE_KEY(bridgeId), null);
  const state = cleanStateFrom(raw);
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const hasCdns = !!o.cdns && typeof o.cdns === "object";
    const hasManualIps = !!o.manualIps && typeof o.manualIps === "object" && !Array.isArray(o.manualIps);
    const legacyManual = cleanIpString(o.manualIp);
    if (!hasCdns) {
      // مهاجرت از نسخه‌ی ۱٫۶ که فقط یک آی‌پی فعال مشترک داشت. فقط به CDN واقعی همان IP نسبت داده می‌شود.
      const legacyActive = cleanIpString(o.activeIp) || cleanIpString(o.manualIp);
      if (legacyActive) {
        try {
          const rows = await pool.query<{ cdn: Cdn }>("select distinct cdn from wn_clean_ips where ip = $1", [legacyActive]);
          const owners = [...new Set(rows.rows.map((x) => x.cdn))].filter((c) => CDNS.includes(c));
          if (owners.length === 1) {
            state.cdns[owners[0]].activeIp = legacyActive;
            if (legacyManual === legacyActive) state.manualIps[owners[0]] = legacyManual;
          }
        } catch {
          /* table may not exist yet */
        }
      }
    }
    // مهاجرت از ورودی دستی مشترک نسخه‌ی ۱٫۶٫۱: فقط به CDN واقعیِ همان IP نسبت داده می‌شود.
    if (legacyManual && !hasManualIps) {
      try {
        const rows = await pool.query<{ cdn: Cdn }>("select distinct cdn from wn_clean_ips where ip = $1", [legacyManual]);
        const owners = [...new Set(rows.rows.map((x) => x.cdn))].filter((c) => CDNS.includes(c));
        const activeOwners = CDNS.filter((c) => state.cdns[c].activeIp === legacyManual);
        const owner = owners.length === 1 ? owners[0] : activeOwners.length === 1 ? activeOwners[0] : "";
        if (owner) state.manualIps[owner] = legacyManual;
      } catch {
        /* table may not exist yet */
      }
    }
  }
  return state;
}

export async function setBridgeCleanMeta(
  bridgeId: string,
  patch: { auto?: boolean; manualIps?: Partial<Record<Cdn, string>> },
): Promise<BridgeCleanState> {
  const cur = await getBridgeCleanState(bridgeId);
  const next: BridgeCleanState = cleanStateFrom(cur);
  if (patch.manualIps) {
    for (const cdn of CDNS) {
      if (patch.manualIps[cdn] !== undefined) next.manualIps[cdn] = cleanIpString(patch.manualIps[cdn]);
    }
  }
  if (patch.auto !== undefined) next.auto = !!patch.auto;
  await setSetting(STATE_KEY(bridgeId), next);
  return next;
}

export async function setCdnCleanState(
  bridgeId: string,
  cdn: Cdn,
  patch: { activeIp?: string },
): Promise<BridgeCleanState> {
  const cur = await getBridgeCleanState(bridgeId);
  const next: BridgeCleanState = cleanStateFrom(cur);
  if (patch.activeIp !== undefined) next.cdns[cdn].activeIp = cleanIpString(patch.activeIp);
  await setSetting(STATE_KEY(bridgeId), next);
  return next;
}

/** آی‌پی تمیز مؤثر برای ساخت کانفیگ Xray؛ برای هر CDN فقط IP همان CDN. */
export async function getEffectiveCleanIps(bridgeId: string): Promise<Record<Cdn, string>> {
  const s = await getBridgeCleanState(bridgeId);
  return {
    cloudflare: s.cdns.cloudflare.activeIp || "",
    arvan: s.cdns.arvan.activeIp || "",
  };
}

/** حذف کامل وضعیت آی‌پی تمیز یک بریج (هنگام حذف بریج/لوکیشن). */
export async function clearBridgeCleanState(bridgeId: string): Promise<void> {
  await Promise.all(
    [STATE_KEY(bridgeId), `cipstate:${bridgeId}`, `cipauto:${bridgeId}`, `ciplock:${bridgeId}`, `cipconf:${bridgeId}`, `cipblack:${bridgeId}`, LEGACY_KEY(bridgeId)].map((k) =>
      deleteSetting(k).catch(() => undefined),
    ),
  );
}

// ───── DB ─────

export async function listCleanIps(cdn?: Cdn, proto?: Proto): Promise<CleanIp[]> {
  let q = "select ip, cdn, proto, latency_ms, code, ok_at from wn_clean_ips";
  const params: string[] = [];
  const conds: string[] = [];
  if (cdn) {
    conds.push(`cdn = $${params.length + 1}`);
    params.push(cdn);
  }
  if (proto) {
    conds.push(`proto = $${params.length + 1}`);
    params.push(proto);
  }
  if (conds.length) q += " where " + conds.join(" and ");
  q += " order by latency_ms nulls last, ok_at desc";
  const r = await pool.query(q, params);
  return r.rows.map((row) => ({
    ip: row.ip,
    cdn: row.cdn as Cdn,
    proto: row.proto as Proto,
    latencyMs: row.latency_ms,
    code: row.code,
    okAt: new Date(row.ok_at).getTime(),
  }));
}

/** لیست یکتای آی‌پی‌های تمیز برای نمایش در اسکنر و انتخاب خودکار. */
export async function listCleanIpSummaries(): Promise<CleanIpSummary[]> {
  const rows = await listCleanIps();
  const byKey = new Map<string, CleanIpSummary>();
  for (const r of rows) {
    const key = `${r.cdn}:${r.ip}`;
    const cur = byKey.get(key) ?? {
      ip: r.ip,
      cdn: r.cdn,
      latencyMs: null,
      code: null,
      okAt: r.okAt,
      protocols: {},
    };
    cur.protocols[r.proto] = { latencyMs: r.latencyMs, code: r.code };
    cur.okAt = Math.max(cur.okAt, r.okAt);
    cur.code = r.code ?? cur.code;
    if (r.latencyMs !== null) cur.latencyMs = Math.max(cur.latencyMs ?? 0, r.latencyMs);
    byKey.set(key, cur);
  }
  return [...byKey.values()].sort((a, b) => (a.latencyMs ?? 99999) - (b.latencyMs ?? 99999));
}

export async function upsertCleanIp(
  ip: string,
  cdn: Cdn,
  proto: Proto,
  latencyMs: number | null,
  code: number,
): Promise<void> {
  await pool.query(
    `insert into wn_clean_ips (ip, cdn, proto, latency_ms, code, ok_at)
     values ($1, $2, $3, $4, $5, now())
     on conflict (cdn, proto, ip) do update
     set latency_ms = excluded.latency_ms, code = excluded.code, ok_at = now()`,
    [ip, cdn, proto, latencyMs, code],
  );
}

export async function deleteCleanIp(ip: string, cdn: Cdn, proto: Proto): Promise<void> {
  await pool.query("delete from wn_clean_ips where ip = $1 and cdn = $2 and proto = $3", [ip, cdn, proto]);
}

/** حذف یک آی‌پی از لیست (همه‌ی پروتکل‌ها یا کل یک CDN). */
export async function deleteCleanIpRows(ip: string, cdn?: Cdn): Promise<void> {
  if (cdn) await pool.query("delete from wn_clean_ips where ip = $1 and cdn = $2", [ip, cdn]);
  else await pool.query("delete from wn_clean_ips where ip = $1", [ip]);
}

export async function isScannedCleanIp(ip: string): Promise<boolean> {
  if (!ip) return false;
  const r = await pool.query("select 1 from wn_clean_ips where ip = $1 limit 1", [ip]);
  return r.rowCount ? r.rowCount > 0 : false;
}

export async function clearAllCleanIps(): Promise<void> {
  await pool.query("delete from wn_clean_ips");
}

// ───── سقف پینگ اسکنر ─────

export const DEFAULT_MAX_PING_MS = 500;
const MAX_PING_KEY = "cleanScanMaxPing";

export function normalizeMaxPing(v: unknown): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return DEFAULT_MAX_PING_MS;
  return Math.max(50, Math.min(5000, n));
}

export async function getCleanMaxPing(): Promise<number> {
  return normalizeMaxPing(await getSetting<unknown>(MAX_PING_KEY, DEFAULT_MAX_PING_MS));
}

export async function saveCleanMaxPing(v: unknown): Promise<number> {
  const n = normalizeMaxPing(v);
  await setSetting(MAX_PING_KEY, n);
  return n;
}

// ───── Scan jobs: همه‌ی CDNهای فعال و همه‌ی پروتکل‌های فعال در یک اسکن ─────

export interface ScanJob {
  id: string;
  bridgeId: string;
  count: number;
  tested: number;
  passed: number;
  startedAt: number;
  doneAt: number;
  running: boolean;
  maxPingMs: number;
  /** برای اینکه پس از پایان اسکن، انتخاب خودکار یک بار دوباره ارزیابی شود. */
  reevaluated?: boolean;
  error?: string;
}

const g = globalThis as typeof globalThis & {
  __winnetScanJobs?: Map<string, ScanJob>;
  __winnetScanRun?: { running: boolean };
};
const JOBS: Map<string, ScanJob> = (g.__winnetScanJobs ??= new Map());
const RUN: { running: boolean } = (g.__winnetScanRun ??= { running: false });

const CONCURRENCY = 16;
const MAX_COUNT = 200;

export interface StartScanResult {
  ok: boolean;
  error?: string;
  jobId?: string;
}

function scanProviders(bridge: BridgeRow): Cdn[] {
  return CDNS.filter((c) => {
    const d = bridge.cdn.providers[c];
    return !!d?.enabled && !!d.domain && !!(d.sni || d.domain);
  });
}

function scanProtos(bridge: BridgeRow): Proto[] {
  return PROTOS.filter((p) => {
    const ps = bridge.cdn.protocols[p];
    // اسکنر همیشه هر سه پروتکل را تست می‌کند (حتی اگر فعلاً روی تانل خاموش باشند)
    // تا آی‌پی‌های تمیز برای هر سه پروتکل معتبر باشند.
    return !!ps?.port && !!ps.path;
  });
}

export async function startScan(bridgeId: string, count: number, maxPingMs?: number): Promise<StartScanResult> {
  if (RUN.running) return { ok: false, error: "یک اسکن در حال اجراست؛ کمی بعد دوباره تلاش کنید." };
  const n = Math.max(1, Math.min(MAX_COUNT, Math.floor(Number(count) || 0)));
  if (n < 1) return { ok: false, error: "تعداد نامعتبر است." };
  const bridge = await getBridge(bridgeId);
  if (!bridge) return { ok: false, error: "بریج پیدا نشد." };
  const providers = scanProviders(bridge);
  if (!providers.length) return { ok: false, error: "هیچ CDN فعالی با دامنه برای اسکن روی این بریج نیست." };
  const protos = scanProtos(bridge);
  if (!protos.some((p) => bridge.cdn.protocols[p]?.enabled)) return { ok: false, error: "هیچ پروتکل فعالی برای اسکن روی این بریج نیست." };
  const maxPing = normalizeMaxPing(maxPingMs);
  await saveCleanMaxPing(maxPing).catch(() => undefined);

  const id = randomUUID().replace(/-/g, "").slice(0, 8);
  const job: ScanJob = {
    id,
    bridgeId,
    count: n,
    tested: 0,
    passed: 0,
    startedAt: Date.now(),
    doneAt: 0,
    running: true,
    maxPingMs: maxPing,
  };
  JOBS.set(id, job);
  if (JOBS.size > 30) {
    const list = [...JOBS.entries()].sort((a, b) => a[1].startedAt - b[1].startedAt);
    for (const [k] of list.slice(0, list.length - 30)) JOBS.delete(k);
  }
  void runScan(job, bridge);
  return { ok: true, jobId: id };
}

async function probeCandidate(bridge: BridgeRow, ip: string, cdn: Cdn, protos: Proto[]): Promise<Partial<Record<Proto, CleanProtocolResult>>> {
  const prov = bridge.cdn.providers[cdn];
  const dd: DomainSet = {
    ...prov,
    enabled: true,
    address: ip,
    host: prov.host || prov.domain,
    sni: prov.sni || prov.domain,
  };
  const out: Partial<Record<Proto, CleanProtocolResult>> = {};
  const results = await Promise.all(
    protos.map(async (proto) => {
      const ps = bridge.cdn.protocols[proto];
      try {
        const r = await probeProtoEndpoint(dd, proto, ps.port, ps.path);
        return { proto, r };
      } catch {
        return { proto, r: { ok: false, code: 0, ms: null, blocked: false } };
      }
    }),
  );
  for (const { proto, r } of results) {
    // نتیجه‌ی هر پروتکل جدا نگه داشته می‌شود؛ پذیرش نهایی بر اساس پروتکل‌های فعال است.
    if (r.ok && r.ms !== null) out[proto] = { latencyMs: r.ms, code: r.code };
  }
  return out;
}

async function runScan(job: ScanJob, bridge: BridgeRow) {
  if (RUN.running) {
    job.error = "اسکن سرور مشغول است.";
    job.running = false;
    job.doneAt = Date.now();
    return;
  }
  RUN.running = true;
  try {
    const providers = scanProviders(bridge);
    const protos = scanProtos(bridge);
    const required = protos.filter((p) => bridge.cdn.protocols[p]?.enabled);
    const candidates = sampleCandidates(providers, job.count);
    job.count = candidates.length;

    for (let i = 0; i < candidates.length; i += CONCURRENCY) {
      const batch = candidates.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (cand) => {
          try {
            const result = await probeCandidate(bridge, cand.ip, cand.cdn, protos);
            const accepted = required.length > 0 && required.every((p) => {
              const row = result[p];
              return !!row && row.latencyMs !== null && row.latencyMs <= job.maxPingMs;
            });
            if (accepted) {
              await deleteCleanIpRows(cand.ip, cand.cdn).catch(() => undefined);
              for (const proto of protos) {
                const row = result[proto];
                if (row && row.latencyMs !== null && row.latencyMs <= job.maxPingMs) {
                  await upsertCleanIp(cand.ip, cand.cdn, proto, row.latencyMs, row.code ?? 0).catch(() => undefined);
                }
              }
              job.passed++;
            } else {
              // آی‌پی ناموفق/کند از لیست حذف می‌شود تا دیگر کاندید سوئیچ نباشد.
              await deleteCleanIpRows(cand.ip, cand.cdn).catch(() => undefined);
            }
          } catch {
            await deleteCleanIpRows(cand.ip, cand.cdn).catch(() => undefined);
          } finally {
            job.tested++;
          }
        }),
      );
    }

    job.running = false;
    job.doneAt = Date.now();
  } catch (e) {
    job.error = (e as Error).message;
    job.running = false;
    job.doneAt = Date.now();
  } finally {
    RUN.running = false;
  }
}

export function getScan(jobId: string): ScanJob | null {
  return JOBS.get(jobId) ?? null;
}

export function isScanRunning(): boolean {
  return RUN.running;
}

// ───── بررسی سلامت همه‌ی آی‌پی‌های ذخیره‌شده ─────

export interface VerifyCleanIpsResult {
  ok: boolean;
  error?: string;
  tested: number;
  alive: number;
  removed: number;
}

const VERIFYING = new Set<string>();
const VERIFY_CONCURRENCY = 12;

/**
 * همه‌ی آی‌پی‌های ذخیره‌شده را با کانفیگ واقعی همین بریج و روی همه‌ی پروتکل‌ها
 * دوباره تست می‌کند؛ آی‌پی‌های قطع‌شده/بالاتر از سقف پینگ از لیست حذف می‌شوند.
 */
export async function verifyCleanIps(bridgeId: string): Promise<VerifyCleanIpsResult> {
  const empty = { tested: 0, alive: 0, removed: 0 };
  const bridge = await getBridge(bridgeId);
  if (!bridge) return { ok: false, error: "بریج پیدا نشد.", ...empty };
  if (RUN.running) return { ok: false, error: "یک اسکن در حال اجراست؛ کمی بعد دوباره تلاش کنید.", ...empty };
  if (VERIFYING.has(bridgeId)) return { ok: false, error: "بررسی همین بریج در حال اجراست.", ...empty };

  VERIFYING.add(bridgeId);
  try {
    const protos = scanProtos(bridge);
    const required = protos.filter((p) => bridge.cdn.protocols[p]?.enabled);
    const maxPing = await getCleanMaxPing();
    const summaries = await listCleanIpSummaries();
    let tested = 0;
    let alive = 0;
    let removed = 0;
    for (let i = 0; i < summaries.length; i += VERIFY_CONCURRENCY) {
      const batch = summaries.slice(i, i + VERIFY_CONCURRENCY);
      await Promise.all(
        batch.map(async (it) => {
          tested++;
          try {
            const result = await probeCandidate(bridge, it.ip, it.cdn, protos);
            const ok = required.length > 0 && required.every((p) => {
              const row = result[p];
              return !!row && row.latencyMs !== null && row.latencyMs <= maxPing;
            });
            if (ok) {
              alive++;
              await deleteCleanIpRows(it.ip, it.cdn).catch(() => undefined);
              for (const proto of protos) {
                const row = result[proto];
                if (row && row.latencyMs !== null && row.latencyMs <= maxPing) {
                  await upsertCleanIp(it.ip, it.cdn, proto, row.latencyMs, row.code ?? 0).catch(() => undefined);
                }
              }
            } else {
              removed++;
              await deleteCleanIpRows(it.ip, it.cdn).catch(() => undefined);
            }
          } catch {
            removed++;
            await deleteCleanIpRows(it.ip, it.cdn).catch(() => undefined);
          }
        }),
      );
    }
    return { ok: true, tested, alive, removed };
  } finally {
    VERIFYING.delete(bridgeId);
  }
}
