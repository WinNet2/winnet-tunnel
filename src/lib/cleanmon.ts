import { addEvent, deleteSetting, getConfig, getSetting, listBridges, setSetting, type BridgeRow } from "./store";
import {
  deleteCleanIpRows,
  getBridgeCleanState,
  getCleanMaxPing,
  isScannedCleanIp,
  listCleanIpSummaries,
  setBridgeCleanState,
  type BridgeCleanState,
} from "./cleanips";
import { applyConfig } from "./apply";
import { getBridgeMon } from "./bridgemon";
import { probeEndpoint, probeProtoEndpoint } from "./netmon";
import { CDNS, PROTOS, type Cdn, type DomainSet, type Proto } from "./types";

export interface CleanRouteHealth {
  cdn: Cdn;
  proto: Proto;
  ok: boolean | null;
  latencyMs: number | null;
  code: number;
  note: string;
}

export interface CleanIpHealth {
  ip: string;
  ok: boolean | null;
  latencyMs: number | null;
  code: number;
  fails: number;
  highs: number;
  checkedAt: number;
  lastSwitchAt: number;
  note: string;
  routes: CleanRouteHealth[];
  pendingIp?: string;
  pendingRounds?: number;
}

/** Per-bridge tuning for clean-IP automatic switching (stored in wn_settings). */
export interface CleanSettings {
  /** Required percentage improvement over the current IP (default 20). */
  betterPct: number;
  /** Required minimum latency gain in milliseconds (default 10). */
  minGainMs: number;
  /** Consecutive winning rounds before switching while the current IP is up. */
  confirmRounds: number;
  /** Minimum minutes between switches while current IP is up; 0 disables it. */
  cooldownMin: number;
  /** How many of the fastest healthy stored IPs to test per round. */
  maxCandidates: number;
  /** Minutes a failed candidate is skipped; 0 disables the temporary blacklist. */
  blacklistMin: number;
}

export const DEFAULT_CLEAN_SETTINGS: CleanSettings = {
  betterPct: 20, minGainMs: 10, confirmRounds: 3, cooldownMin: 10, maxCandidates: 3, blacklistMin: 30,
};

function cleanSettingInt(v: unknown, fallback: number, min: number, max: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeCleanSettings(raw: unknown): CleanSettings {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    betterPct: cleanSettingInt(o.betterPct, DEFAULT_CLEAN_SETTINGS.betterPct, 1, 90),
    minGainMs: cleanSettingInt(o.minGainMs, DEFAULT_CLEAN_SETTINGS.minGainMs, 0, 1000),
    confirmRounds: cleanSettingInt(o.confirmRounds, DEFAULT_CLEAN_SETTINGS.confirmRounds, 1, 10),
    cooldownMin: cleanSettingInt(o.cooldownMin, DEFAULT_CLEAN_SETTINGS.cooldownMin, 0, 1440),
    maxCandidates: cleanSettingInt(o.maxCandidates, DEFAULT_CLEAN_SETTINGS.maxCandidates, 1, 10),
    blacklistMin: cleanSettingInt(o.blacklistMin, DEFAULT_CLEAN_SETTINGS.blacklistMin, 0, 1440),
  };
}

export interface CleanSwitchInfo {
  at: number;
  from: string;
  to: string;
  ms: number | null;
  /** Latency of the previous IP when the switch was decided. */
  fromMs?: number | null;
  rounds?: number;
  reason?: "down" | "high" | "better" | "manual" | "legacy" | "initial";
  source?: "auto" | "manual" | "legacy";
  /** Persian evaluation sentence; translated at display time. */
  note?: string;
}

const r = (id: string, route: string) => `${id}:${route}`;
const OPT_KEY = (bid: string) => `cipstate:${bid}`;
const INFO_KEY = (bid: string) => `cipinfo:${bid}`;
const SETTINGS_KEY = (bid: string) => `cipconf:${bid}`;
const BLACK_KEY = (bid: string) => `cipblack:${bid}`;

interface BridgeCleanRt {
  state: CleanIpHealth | null;
  lastTick: number;
  pending: { ip: string; rounds: number } | null;
  lastSwitch: number;
  busy: boolean;
}

const g = globalThis as typeof globalThis & {
  __winnetCleanRt?: Map<string, BridgeCleanRt>;
  __winnetCleanMonTimer?: ReturnType<typeof setInterval>;
  __winnetCleanMonRun?: boolean;
};
const RT: Map<string, BridgeCleanRt> = (g.__winnetCleanRt ??= new Map());

const TICK_MS = 30_000;
const DOWN_FAILS = 2;
const HIGH_STREAK = 3;

function rtOf(bid: string): BridgeCleanRt {
  let rt = RT.get(bid);
  if (!rt) {
    rt = { state: null, lastTick: 0, pending: null, lastSwitch: 0, busy: false };
    RT.set(bid, rt);
  }
  return rt;
}

function dropCleanRt(bid: string) {
  RT.delete(bid);
}

export function cleanStatesOf(bid: string): CleanIpHealth[] {
  const rt = RT.get(bid);
  return rt?.state ? [rt.state] : [];
}

// ───── تنظیمات سوئیچ خودکار ─────

export async function getCleanSettings(bid: string): Promise<CleanSettings> {
  return normalizeCleanSettings(await getSetting<unknown>(SETTINGS_KEY(bid), {}));
}

export async function saveCleanSettings(bid: string, patch: unknown): Promise<CleanSettings> {
  const cur = await getCleanSettings(bid);
  const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const next = normalizeCleanSettings({ ...cur, ...p });
  await setSetting(SETTINGS_KEY(bid), next);
  return next;
}

// ───── آخرین سوئیچ (پایدار) ─────

export async function getCleanSwitchInfo(bid: string): Promise<CleanSwitchInfo | null> {
  const raw = await getSetting<unknown>(INFO_KEY(bid), null);
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.at === "number") return raw as CleanSwitchInfo;
  // داده‌ی قدیمی به‌صورت نقشه‌ی CDN:پروتکل بود؛ جدیدترین مورد را نمایش می‌دهیم.
  let latest: CleanSwitchInfo | null = null;
  for (const v of Object.values(o)) {
    if (v && typeof v === "object" && typeof (v as CleanSwitchInfo).at === "number") {
      const cur = v as CleanSwitchInfo;
      if (!latest || cur.at > latest.at) latest = cur;
    }
  }
  return latest;
}

export async function saveCleanSwitchInfo(bid: string, info: CleanSwitchInfo): Promise<void> {
  await setSetting(INFO_KEY(bid), info);
  const rt = rtOf(bid);
  rt.lastSwitch = Math.max(rt.lastSwitch, info.at);
  if (rt.state) rt.state.lastSwitchAt = rt.lastSwitch;
}

// ───── لیست سیاه موقت کاندیدهای ناموفق ─────

async function readCleanBlacklist(bid: string): Promise<Record<string, number>> {
  const raw = await getSetting<unknown>(BLACK_KEY(bid), {});
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const now = Date.now();
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(src)) if (typeof v === "number" && Number.isFinite(v) && v > now) out[k] = v;
  if (Object.keys(out).length !== Object.keys(src).length) await setSetting(BLACK_KEY(bid), out).catch(() => undefined);
  return out;
}

async function addCleanBlacklist(bid: string, ip: string, minutes: number): Promise<void> {
  if (minutes <= 0) return;
  const list = await readCleanBlacklist(bid);
  list[ip] = Date.now() + minutes * 60_000;
  await setSetting(BLACK_KEY(bid), list).catch(() => undefined);
}

export async function getCleanBlacklistCount(bid: string): Promise<number> {
  return Object.keys(await readCleanBlacklist(bid)).length;
}

export async function clearCleanBlacklist(bid: string): Promise<void> {
  await deleteSetting(BLACK_KEY(bid));
}

export function clearCleanPending(bid: string): void {
  const rt = RT.get(bid);
  if (!rt) return;
  rt.pending = null;
  if (rt.state) {
    rt.state.pendingIp = undefined;
    rt.state.pendingRounds = undefined;
  }
}

// ───── کمکی‌های ارزیابی ─────

interface RouteRef {
  cdn: Cdn;
  proto: Proto;
  port: number;
  path: string;
}

async function routeSet(b: BridgeRow): Promise<RouteRef[]> {
  const out: RouteRef[] = [];
  const mon = await getBridgeMon(b.id);
  const offCdns = new Set(mon.cdnOverride);
  const keepProto = mon.protoActive && b.cdn.protocols[mon.protoActive]?.enabled ? mon.protoActive : null;
  for (const cdn of CDNS) {
    if (offCdns.has(cdn)) continue;
    const d = b.cdn.providers[cdn];
    if (!d?.enabled || !(d.domain || d.sni)) continue;
    for (const proto of PROTOS) {
      if (keepProto && proto !== keepProto) continue;
      const ps = b.cdn.protocols[proto];
      if (!ps?.enabled || !ps.port || !ps.path) continue;
      out.push({ cdn, proto, port: ps.port, path: ps.path });
    }
  }
  return out;
}

function withIp(b: BridgeRow, cdn: Cdn, ip: string): DomainSet {
  const d = b.cdn.providers[cdn];
  return {
    ...d,
    enabled: true,
    address: ip,
    host: d.host || d.domain,
    sni: d.sni || d.domain,
  };
}

async function probeRoute(b: BridgeRow, route: RouteRef, ip: string) {
  try {
    return await probeEndpoint(withIp(b, route.cdn, ip), route.proto, route.port, route.path);
  } catch {
    return { ok: false, ms: null, code: 0, blocked: false };
  }
}

interface EvalBest {
  ip: string;
  ms: number;
  code: number;
  cdn: Cdn;
}

/** ارزیابی کامل یک کاندید روی همه‌ی مسیرهای فعال بریج با میانه‌ی ۳ نمونه. */
async function evalCleanCandidate(b: BridgeRow, ip: string, cdn: Cdn, routes: RouteRef[], maxPing: number): Promise<EvalBest | null> {
  if (!routes.length) return null;
  const results = await Promise.all(
    routes.map(async (route) => {
      try {
        const r = await probeProtoEndpoint(withIp(b, route.cdn, ip), route.proto, route.port, route.path);
        return { route, r };
      } catch {
        return { route, r: { ok: false, ms: null, code: 0, blocked: false } };
      }
    }),
  );
  let worst = 0;
  let code = 0;
  for (const { r } of results) {
    if (!r.ok || r.ms === null || r.ms > maxPing) return null;
    worst = Math.max(worst, r.ms);
    code = r.code;
  }
  return { ip, ms: worst, code, cdn };
}

async function applyActiveIp(b: BridgeRow, rt: BridgeCleanRt, from: string, best: EvalBest, opts: { reason: CleanSwitchInfo["reason"]; rounds: number; note: string }): Promise<boolean> {
  await setBridgeCleanState(b.id, { activeIp: best.ip });
  let res: { ok: boolean };
  try {
    res = await applyConfig();
  } catch {
    res = { ok: false };
  }
  if (!res.ok) {
    await setBridgeCleanState(b.id, { activeIp: from }).catch(() => undefined);
    if (rt.state) rt.state.note = "اعمال سوئیچ ناموفق بود، به IP قبلی برگشت";
    rt.pending = null;
    return false;
  }
  const now = Date.now();
  const info: CleanSwitchInfo = {
    at: now,
    from,
    to: best.ip,
    ms: best.ms,
    fromMs: rt.state?.latencyMs ?? null,
    rounds: opts.rounds,
    reason: opts.reason,
    source: "auto",
    note: opts.note,
  };
  await saveCleanSwitchInfo(b.id, info).catch(() => undefined);
  rt.lastSwitch = now;
  rt.pending = null;
  rt.state = {
    ip: best.ip,
    ok: true,
    latencyMs: best.ms,
    code: best.code,
    fails: 0,
    highs: 0,
    checkedAt: now,
    lastSwitchAt: now,
    note: opts.note,
    routes: [],
    pendingIp: undefined,
    pendingRounds: undefined,
  };
  await addEvent(
    "ok",
    "cleanip",
    `آی‌پی تمیز ${from || "—"} بریج «${b.name}» به ${best.ip} سوئیچ شد (${best.ms} ms)`,
  ).catch(() => undefined);
  return true;
}

async function chooseCandidate(b: BridgeRow, rt: BridgeCleanRt, routes: RouteRef[], settings: CleanSettings, currentIp: string, maxPing: number): Promise<EvalBest | null> {
  const blocked = await readCleanBlacklist(b.id);
  const summaries = await listCleanIpSummaries();
  const seen = new Set<string>();
  const cands = summaries
    .filter((x) => x.ip !== currentIp && !blocked[x.ip] && !seen.has(x.ip) && seen.add(x.ip))
    .filter((x) => b.cdn.providers[x.cdn]?.enabled && (b.cdn.providers[x.cdn].domain || b.cdn.providers[x.cdn].sni))
    .sort((x, y) => (x.latencyMs ?? 99999) - (y.latencyMs ?? 99999))
    .slice(0, settings.maxCandidates);

  let best: EvalBest | null = null;
  for (const cand of cands) {
    const ev = await evalCleanCandidate(b, cand.ip, cand.cdn, routes, maxPing);
    if (!ev) {
      await addCleanBlacklist(b.id, cand.ip, settings.blacklistMin);
      // کاندید ناموفق از لیست حذف می‌شود تا دوباره انتخاب نشود.
      await deleteCleanIpRows(cand.ip).catch(() => undefined);
      continue;
    }
    if (!best || ev.ms < best.ms) best = ev;
  }
  return best;
}

async function pickInitial(b: BridgeRow, rt: BridgeCleanRt, routes: RouteRef[], settings: CleanSettings, maxPing: number): Promise<boolean> {
  const summaries = await listCleanIpSummaries();
  if (!summaries.length) {
    rt.state = {
      ip: "",
      ok: null,
      latencyMs: null,
      code: 0,
      fails: 0,
      highs: 0,
      checkedAt: Date.now(),
      lastSwitchAt: rt.lastSwitch,
      note: "هنوز آی‌پی تمیزی اسکن نشده است؛ از صفحه‌ی «آی‌پی تمیز» در منو اسکن کنید.",
      routes: [],
    };
    return false;
  }
  const best = await chooseCandidate(b, rt, routes, { ...settings, maxCandidates: Math.max(settings.maxCandidates, 3) }, "", maxPing);
  if (!best) {
    rt.state = {
      ip: "",
      ok: null,
      latencyMs: null,
      code: 0,
      fails: 0,
      highs: 0,
      checkedAt: Date.now(),
      lastSwitchAt: rt.lastSwitch,
      note: "هیچ جایگزین سالمی پیدا نشد",
      routes: [],
    };
    return false;
  }
  const note = `ارزیابی: ${best.ip} با میانه‌ی ۳ نمونه ${best.ms} ms انتخاب شد.`;
  return applyActiveIp(b, rt, "", best, { reason: "initial", rounds: 1, note });
}

// ───── مانیتور ─────

async function tickBridge(b: BridgeRow): Promise<void> {
  const rt = rtOf(b.id);
  if (rt.busy) return;
  rt.busy = true;
  try {
    const settings = await getCleanSettings(b.id);
    const state: BridgeCleanState = await getBridgeCleanState(b.id);
    const routes = await routeSet(b);
    const maxPing = await getCleanMaxPing();
    const info = await getCleanSwitchInfo(b.id);
    if (info && info.at > rt.lastSwitch) rt.lastSwitch = info.at;
    let activeIp = state.activeIp || state.manualIp || "";

    if (!routes.length) {
      rt.state = {
        ip: activeIp,
        ok: false,
        latencyMs: null,
        code: 0,
        fails: 0,
        highs: 0,
        checkedAt: Date.now(),
        lastSwitchAt: rt.lastSwitch,
        note: "پروتکل/دامنه غیرفعال",
        routes: [],
      };
      return;
    }

    // کادر دستی خالی است (یا هنوز آی‌پی خودکاری انتخاب نشده): بهترین آی‌پی اسکن‌شده انتخاب می‌شود.
    if (!activeIp) {
      await pickInitial(b, rt, routes, settings, maxPing);
      return;
    }

    const prevState = rt.state;
    const sameIp = prevState?.ip === activeIp;
    const routeResults = await Promise.all(
      routes.map(async (route): Promise<CleanRouteHealth> => {
        const res = await probeRoute(b, route, activeIp);
        return {
          cdn: route.cdn,
          proto: route.proto,
          ok: res.ok && res.ms !== null ? true : false,
          latencyMs: res.ms,
          code: res.code ?? 0,
          note: res.ok ? "" : "قطع",
        };
      }),
    );
    const okAll = routeResults.every((x) => x.ok === true && x.latencyMs !== null);
    const maxRouteMs = okAll ? Math.max(0, ...routeResults.map((x) => x.latencyMs ?? 0)) : null;
    const high = okAll && maxRouteMs !== null && maxRouteMs > maxPing;
    const st: CleanIpHealth = {
      ip: activeIp,
      ok: okAll,
      latencyMs: maxRouteMs,
      code: routeResults.find((x) => !x.ok)?.code ?? routeResults[0]?.code ?? 0,
      fails: okAll ? 0 : (sameIp ? prevState?.fails ?? 0 : 0) + 1,
      highs: high ? (sameIp ? prevState?.highs ?? 0 : 0) + 1 : 0,
      checkedAt: Date.now(),
      lastSwitchAt: rt.lastSwitch,
      note: !okAll
        ? "قطع"
        : high
          ? `تأخیر بالا (${maxRouteMs} ms)`
          : "آی‌پی فعلی سالم است",
      routes: routeResults,
    };
    rt.state = st;

    const dead = st.fails >= DOWN_FAILS;
    const highStreak = st.highs >= HIGH_STREAK;

    if (!okAll) {
      if (st.fails >= DOWN_FAILS && (await isScannedCleanIp(activeIp))) {
        // آی‌پی قطع‌شده از لیست اسکن‌شده‌ها هم حذف می‌شود.
        await deleteCleanIpRows(activeIp).catch(() => undefined);
      }
      rt.pending = null;
      st.pendingIp = undefined;
      st.pendingRounds = undefined;
    }

    if (!state.auto) {
      rt.pending = null;
      st.pendingIp = undefined;
      st.pendingRounds = undefined;
      return;
    }

    // وقتی IP فعلی سالم است هم کاندید سریع‌تر ارزیابی می‌شود؛ اما در بازه‌ی cooldown
    // فقط قطع کامل IP اجازه‌ی سوئیچ فوری می‌دهد.
    if (!dead && settings.cooldownMin > 0 && Date.now() - rt.lastSwitch < settings.cooldownMin * 60_000) {
      if (highStreak)
        st.note = `تغییر لازم است؛ تا ${settings.cooldownMin} دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل IP.`;
      rt.pending = null;
      st.pendingIp = undefined;
      st.pendingRounds = undefined;
      return;
    }

    const best = await chooseCandidate(b, rt, routes, settings, activeIp, maxPing);
    if (!best) {
      st.note = "هیچ جایگزین سالمی پیدا نشد";
      rt.pending = null;
      st.pendingIp = undefined;
      st.pendingRounds = undefined;
      return;
    }

    const curMs = st.latencyMs;
    const better = settings.betterPct / 100;
    const enough =
      dead ||
      highStreak ||
      curMs === null ||
      (best.ms <= curMs * (1 - better) && curMs - best.ms >= settings.minGainMs);
    if (!enough) {
      st.note = `${best.ip} (میانه‌ی ۳ نمونه: ${best.ms} ms) به‌اندازه‌ی کافی از ${activeIp} (${curMs ?? "—"} ms) سریع‌تر نیست (حداقل ${settings.betterPct}٪ و ${settings.minGainMs} ms).`;
      rt.pending = null;
      st.pendingIp = undefined;
      st.pendingRounds = undefined;
      return;
    }

    const rounds = (rt.pending?.rounds ?? 0) + 1;
    rt.pending = { ip: best.ip, rounds };
    const need = dead ? 1 : settings.confirmRounds;
    if (rounds < need) {
      st.pendingIp = best.ip;
      st.pendingRounds = rounds;
      st.note = `${best.ip} (میانه‌ی ۳ نمونه: ${best.ms} ms) از ${activeIp} (${curMs ?? "قطع"}) بهتر است؛ تأیید ${rounds} از ${need} راند.`;
      return;
    }

    const evalNote = dead
      ? `ارزیابی: ${activeIp} قطع بود؛ ${best.ip} با میانه‌ی ۳ نمونه ${best.ms} ms در ${rounds} راند تأیید شد.`
      : `ارزیابی: ${best.ip} با میانه‌ی ۳ نمونه ${best.ms} ms در ${rounds} راند پیاپی از ${activeIp} (${curMs ?? "—"} ms) بهتر بود.`;
    await applyActiveIp(b, rt, activeIp, best, { reason: dead ? "down" : "high", rounds, note: `سوئیچ خودکار به ${best.ip} (${best.ms} ms) — ${evalNote}` });
  } finally {
    rt.lastTick = Date.now();
    rt.busy = false;
  }
}

export async function cleanTick(): Promise<void> {
  if (g.__winnetCleanMonRun) return;
  g.__winnetCleanMonRun = true;
  try {
    const rows = await listBridges();
    if ((await getConfig()).role !== "kharej") return;
    const alive = new Set(rows.map((x) => x.id));
    for (const k of [...RT.keys()]) if (!alive.has(k)) RT.delete(k);
    for (const b of rows) await tickBridge(b).catch(() => undefined);
  } catch (e) {
    addEvent("warn", "cleanip", `مانیتور آی‌پی تمیز ناموفق بود: ${(e as Error).message}`).catch(() => undefined);
  } finally {
    g.__winnetCleanMonRun = false;
  }
}

export async function cleanTickFor(bid: string): Promise<void> {
  const b = (await listBridges()).find((x) => x.id === bid);
  if (b) await tickBridge(b).catch(() => undefined);
}

/** حذف کامل تنظیمات و حافظه‌ی مانیتور آی‌پی تمیز یک بریج. */
export async function dropCleanBridge(bid: string): Promise<void> {
  dropCleanRt(bid);
  await Promise.all(
    [OPT_KEY(bid), `cipstate:${bid}`, `cipauto:${bid}`, `ciplast:${bid}`, `ciplock:${bid}`, `cipconf:${bid}`, `cipinfo:${bid}`, `cipblack:${bid}`, `cip:${bid}`].map((k) =>
      deleteSetting(k).catch(() => undefined),
    ),
  );
}

export function startCleanMon(): void {
  if (g.__winnetCleanMonTimer) return;
  g.__winnetCleanMonTimer = setInterval(() => void cleanTick(), TICK_MS);
  setTimeout(() => void cleanTick(), 5000);
}
