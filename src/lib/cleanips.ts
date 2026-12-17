import { randomUUID } from "node:crypto";
import { pool } from "@/db";
import { getBridge, getSetting, setSetting, type BridgeRow } from "./store";
import { probeEndpoint } from "./netmon";
import { CDNS, PROTOS, normalizeCleanIpMap, type CleanIpMap, type Cdn, type DomainSet, type Proto } from "./types";

export interface CleanIp {
  ip: string;
  cdn: Cdn;
  proto: Proto;
  latencyMs: number | null;
  code: number | null;
  okAt: number;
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

/**
 * دامنه‌ی خنثی برای هر CDN؛ اسکن با SNI/Host این دامنه‌ها انجام می‌شود
 * تا نام دامنه‌ی خودمان در درخواست‌ها و مسیر CDN دیده نشود.
 */
const NEUTRAL: Record<Cdn, { host: string; sni: string; path: string }> = {
  cloudflare: { host: "www.cloudflare.com", sni: "www.cloudflare.com", path: "/cdn-cgi/trace" },
  arvan: { host: "arvancloud.ir", sni: "arvancloud.ir", path: "/" },
};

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

export async function upsertCleanIp(ip: string, cdn: Cdn, proto: Proto, latencyMs: number, code: number): Promise<void> {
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

export async function clearCleanIps(cdn: Cdn, proto: Proto): Promise<void> {
  await pool.query("delete from wn_clean_ips where cdn = $1 and proto = $2", [cdn, proto]);
}

// ───── انتخاب آی‌پی تمیز روی بریج (برای هر CDN × پروتکل) ─────

const cipKey = (bridgeId: string) => `cip:${bridgeId}`;

/** انتخاب فعلی آی‌پی تمیز برای یک بریج. */
export async function getCleanIpMap(bridgeId: string): Promise<CleanIpMap> {
  return normalizeCleanIpMap(await getSetting<unknown>(cipKey(bridgeId), {}));
}

/** انتخاب/برداشتن آی‌پی تمیز برای یک (CDN، پروتکل) روی یک بریج. */
export async function setBridgeCleanIp(
  bridgeId: string,
  cdn: Cdn,
  proto: Proto,
  ip: string | null,
): Promise<CleanIpMap> {
  const cur = await getCleanIpMap(bridgeId);
  const next: CleanIpMap = { ...cur, [cdn]: { ...(cur[cdn] ?? {}) } };
  const sub = next[cdn] as Partial<Record<Proto, string>>;
  if (ip) sub[proto] = ip;
  else delete sub[proto];
  if (!Object.keys(sub).length) delete next[cdn];
  await setSetting(cipKey(bridgeId), next);
  return next;
}

// ───── Scan jobs ─────

export interface ScanJob {
  id: string;
  bridgeId: string;
  cdn: Cdn;
  proto: Proto;
  count: number;
  tested: number;
  passed: number;
  startedAt: number;
  doneAt: number;
  running: boolean;
  error?: string;
}

const g = globalThis as typeof globalThis & {
  __winnetScanJobs?: Map<string, ScanJob>;
  __winnetScanRun?: { running: boolean };
};
const JOBS: Map<string, ScanJob> = (g.__winnetScanJobs ??= new Map());
const RUN: { running: boolean } = (g.__winnetScanRun ??= { running: false });

const CONCURRENCY = 40;
const MAX_COUNT = 200;

export interface StartScanResult {
  ok: boolean;
  error?: string;
  jobId?: string;
}

export async function startScan(bridgeId: string, cdn: Cdn, proto: Proto, count: number): Promise<StartScanResult> {
  if (RUN.running) return { ok: false, error: "یک اسکن در حال اجراست؛ کمی بعد دوباره تلاش کنید." };
  if (!CDNS.includes(cdn)) return { ok: false, error: "CDN نامعتبر است." };
  if (!PROTOS.includes(proto)) return { ok: false, error: "پروتکل نامعتبر است." };
  const n = Math.max(1, Math.min(MAX_COUNT, Math.floor(Number(count) || 0)));
  if (n < 1) return { ok: false, error: "تعداد نامعتبر است." };

  const bridge = await getBridge(bridgeId);
  if (!bridge) return { ok: false, error: "بریج پیدا نشد." };

  const d = bridge.cdn.providers[cdn];
  if (!d || !d.enabled) return { ok: false, error: "این CDN روی این بریج فعال نیست." };
  if (!d.domain) return { ok: false, error: "دامنه‌ی این CDN در تنظیمات بریج خالی است." };
  const ps = bridge.cdn.protocols[proto];
  if (!ps || !ps.enabled) return { ok: false, error: "این پروتکل روی این بریج فعال نیست." };
  if (!ps.port || !ps.path) return { ok: false, error: "پورت یا مسیر این پروتکل تنظیم نشده." };

  const id = randomUUID().replace(/-/g, "").slice(0, 8);
  const job: ScanJob = {
    id,
    bridgeId,
    cdn,
    proto,
    count: n,
    tested: 0,
    passed: 0,
    startedAt: Date.now(),
    doneAt: 0,
    running: true,
  };
  JOBS.set(id, job);
  if (JOBS.size > 30) {
    const list = [...JOBS.entries()].sort((a, b) => a[1].startedAt - b[1].startedAt);
    for (const [k] of list.slice(0, list.length - 30)) JOBS.delete(k);
  }
  void runScan(job, bridge);
  return { ok: true, jobId: id };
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
    const ps = bridge.cdn.protocols[job.proto];
    const existing = new Set((await listCleanIps(job.cdn, job.proto)).map((x) => x.ip));
    const ranges = job.cdn === "cloudflare" ? CF_RANGES : ARVAN_RANGES;
    const candidates = sampleFrom(ranges, job.count);
    job.count = candidates.length;
    const neutral = NEUTRAL[job.cdn];

    for (let i = 0; i < candidates.length; i += CONCURRENCY) {
      const batch = candidates.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (ip) => {
          try {
            const dd: DomainSet = {
              enabled: true,
              domain: neutral.host,
              address: ip,
              host: neutral.host,
              sni: neutral.sni,
            };
            const r = await probeEndpoint(dd, "xhttp", ps.port, neutral.path);
            job.tested++;
            if (r.ok && r.ms !== null) {
              job.passed++;
              await upsertCleanIp(ip, job.cdn, job.proto, r.ms, r.code).catch(() => {});
            } else if (existing.has(ip)) {
              await deleteCleanIp(ip, job.cdn, job.proto).catch(() => {});
            }
          } catch {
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

// ───── بررسی مجدد (re-probe) آی‌پی‌های فعلی ─────

export interface ReprobeResult {
  ok: boolean;
  error?: string;
  probed: number;
  alive: number;
  removed: number;
}

const REPROBING = new Set<string>();
const REPROBE_CONCURRENCY = 12;
const REPROBE_MAX = 200;

/**
 * آی‌پی‌های فعلی همین بریج را دوباره probe می‌کند:
 * سالم‌ها با پینگ جدید آپدیت، مرده‌ها از لیست حذف می‌شوند.
 */
export async function reprobeCleanIps(bridgeId: string): Promise<ReprobeResult> {
  const empty = { probed: 0, alive: 0, removed: 0 };
  const bridge = await getBridge(bridgeId);
  if (!bridge) return { ok: false, error: "بریج پیدا نشد.", ...empty };
  if (RUN.running) return { ok: false, error: "یک اسکن در حال اجراست؛ کمی بعد دوباره تلاش کنید.", ...empty };
  if (REPROBING.has(bridgeId)) return { ok: false, error: "بررسی مجدد همین بریج در حال اجراست.", ...empty };

  REPROBING.add(bridgeId);
  let probed = 0;
  let alive = 0;
  let removed = 0;
  try {
    const jobs: { cdn: Cdn; proto: Proto; ip: string }[] = [];
    for (const cdn of CDNS) {
      const prov = bridge.cdn.providers[cdn];
      if (!prov || !prov.enabled) continue;
      if (!prov.address && !prov.domain) continue;
      for (const proto of PROTOS) {
        const ps = bridge.cdn.protocols[proto];
        if (!ps || !ps.enabled || !ps.port || !ps.path) continue;
        const list = await listCleanIps(cdn, proto);
        for (const it of list) jobs.push({ cdn, proto, ip: it.ip });
      }
    }
    if (!jobs.length) return { ok: true, probed: 0, alive: 0, removed: 0 };

    const slice = jobs.slice(0, REPROBE_MAX);
    for (let i = 0; i < slice.length; i += REPROBE_CONCURRENCY) {
      const batch = slice.slice(i, i + REPROBE_CONCURRENCY);
      await Promise.all(
        batch.map(async (j) => {
          const prov = bridge.cdn.providers[j.cdn];
          const ps = bridge.cdn.protocols[j.proto];
          try {
            const dd: DomainSet = {
              ...prov,
              address: j.ip,
              host: prov.host || prov.domain,
              sni: prov.sni || prov.domain,
            };
            const r = await probeEndpoint(dd, j.proto, ps.port, ps.path);
            probed++;
            if (r.ok && r.ms !== null) {
              alive++;
              await upsertCleanIp(j.ip, j.cdn, j.proto, r.ms, r.code).catch(() => {});
            } else {
              removed++;
              await deleteCleanIp(j.ip, j.cdn, j.proto).catch(() => {});
            }
          } catch {
            probed++;
          }
        }),
      );
    }
    return { ok: true, probed, alive, removed };
  } finally {
    REPROBING.delete(bridgeId);
  }
}
