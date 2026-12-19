import { addEvent, deleteSetting, getBridge, getConfig, getSetting, listBridges, setSetting, type BridgeRow } from "./store";
import {
  deleteCleanIpRows,
  getBridgeCleanState,
  getCleanMaxPing,
  listCleanIpSummaries,
  setCdnCleanState,
  type BridgeCleanState,
  type CleanIpSummary,
} from "./cleanips";
import { applyConfig } from "./apply";
import { getBridgeMon } from "./bridgemon";
import { probeEndpoint, probeProtoEndpoint } from "./netmon";
import { CDN_LABEL, CDNS, PROTOS, type Cdn, type DomainSet, type Proto } from "./types";

export interface CleanRouteHealth {
  cdn: Cdn;
  proto: Proto;
  ok: boolean | null;
  latencyMs: number | null;
  code: number;
  note: string;
}

export interface CleanIpHealth {
  /** CDN این مانیتور؛ هر مانیتور فقط مسیرهای همین CDN را می‌سنجد. */
  cdn: Cdn;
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
  cdn?: Cdn;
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

const OPT_KEY = (bid: string) => `cipstate:${bid}`;
const INFO_KEY = (bid: string) => `cipinfo:${bid}`;
const SETTINGS_KEY = (bid: string) => `cipconf:${bid}`;
const BLACK_KEY = (bid: string) => `cipblack:${bid}`;

interface CdnRuntime {
  state: CleanIpHealth | null;
  pending: { ip: string; rounds: number } | null;
  lastSwitch: number;
  /** آخرین باری که کاندیدهای «بهتر» این CDN واقعاً تست شدند. */
  lastCandidateAt: number;
}

interface BridgeCleanRt {
  cdns: Record<Cdn, CdnRuntime>;
  busy: boolean;
  again: boolean;
}

function emptyCdnRuntime(): CdnRuntime {
  return { state: null, pending: null, lastSwitch: 0, lastCandidateAt: 0 };
}

function emptyBridgeRt(): BridgeCleanRt {
  return {
    cdns: { cloudflare: emptyCdnRuntime(), arvan: emptyCdnRuntime() },
    busy: false,
    again: false,
  };
}

const g = globalThis as typeof globalThis & {
  __winnetCleanRt?: Map<string, BridgeCleanRt>;
  __winnetCleanMonTimer?: ReturnType<typeof setInterval>;
  __winnetCleanMonRun?: boolean;
};
const RT: Map<string, BridgeCleanRt> = (g.__winnetCleanRt ??= new Map());

const TICK_MS = 60_000;
/** وقتی IP فعال سالم است، کاندیدهای سریع‌تر را حداکثر هر ۳ دقیقه دوباره تست کن (نه هر تیک). */
const CANDIDATE_SCAN_MS = 3 * 60_000;
const DOWN_FAILS = 2;
const HIGH_STREAK = 3;

function rtOf(bid: string): BridgeCleanRt {
  let rt = RT.get(bid);
  if (!rt) {
    rt = emptyBridgeRt();
    RT.set(bid, rt);
  }
  for (const c of CDNS) if (!rt.cdns[c]) rt.cdns[c] = emptyCdnRuntime();
  return rt;
}

function dropCleanRt(bid: string) {
  RT.delete(bid);
}

/** وضعیت زنده‌ی مانیتورهای هر CDN برای یک بریج. */
export function cleanStatesOf(bid: string): CleanIpHealth[] {
  const rt = RT.get(bid);
  if (!rt) return [];
  return CDNS.map((c) => rt.cdns[c]?.state).filter((x): x is CleanIpHealth => !!x);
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
  const rt = RT.get(bid);
  if (rt) for (const c of CDNS) rt.cdns[c].lastCandidateAt = 0;
  return next;
}

// ───── آخرین سوئیچ هر CDN (پایدار) ─────

export async function getCleanSwitchInfo(bid: string): Promise<Partial<Record<Cdn, CleanSwitchInfo>>> {
  const raw = await getSetting<unknown>(INFO_KEY(bid), {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  // نسخه‌ی ۱٫۶ فقط یک سوئیچ مشترک ذخیره می‌کرد؛ اگر CDN آن مشخص بود نگه می‌داریم.
  if (typeof o.at === "number") {
    const cdn = o.cdn;
    return cdn && (CDNS as readonly string[]).includes(String(cdn)) ? { [cdn as Cdn]: raw as CleanSwitchInfo } : {};
  }
  const out: Partial<Record<Cdn, CleanSwitchInfo>> = {};
  for (const c of CDNS) {
    const v = o[c];
    if (v && typeof v === "object" && typeof (v as CleanSwitchInfo).at === "number") out[c] = v as CleanSwitchInfo;
  }
  return out;
}

export async function saveCleanSwitchInfo(bid: string, info: CleanSwitchInfo): Promise<void> {
  const cdn = info.cdn;
  if (!cdn) return;
  const all = await getCleanSwitchInfo(bid);
  all[cdn] = { ...info, cdn };
  await setSetting(INFO_KEY(bid), all);
  const crt = rtOf(bid).cdns[cdn];
  crt.lastSwitch = Math.max(crt.lastSwitch, info.at);
  if (crt.state) crt.state.lastSwitchAt = crt.lastSwitch;
}

// ───── لیست سیاه موقت کاندیدهای ناموفق (برای هر CDN جدا) ─────

async function readCleanBlacklist(bid: string): Promise<Record<string, number>> {
  const raw = await getSetting<unknown>(BLACK_KEY(bid), {});
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const now = Date.now();
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(src)) if (typeof v === "number" && Number.isFinite(v) && v > now) out[k] = v;
  if (Object.keys(out).length !== Object.keys(src).length) await setSetting(BLACK_KEY(bid), out).catch(() => undefined);
  return out;
}

async function addCleanBlacklist(bid: string, cdn: Cdn, ip: string, minutes: number): Promise<void> {
  if (minutes <= 0) return;
  const list = await readCleanBlacklist(bid);
  list[`${cdn}:${ip}`] = Date.now() + minutes * 60_000;
  await setSetting(BLACK_KEY(bid), list).catch(() => undefined);
}

export async function getCleanBlacklistCount(bid: string): Promise<number> {
  return Object.keys(await readCleanBlacklist(bid)).length;
}

export async function clearCleanBlacklist(bid: string): Promise<void> {
  await deleteSetting(BLACK_KEY(bid));
}

export function clearCleanPending(bid: string, cdns?: Cdn[]): void {
  const rt = RT.get(bid);
  if (!rt) return;
  for (const c of cdns?.length ? cdns : CDNS) {
    const crt = rt.cdns[c];
    if (!crt) continue;
    crt.pending = null;
    if (crt.state) {
      crt.state.pendingIp = undefined;
      crt.state.pendingRounds = undefined;
    }
  }
}

// ───── کمکی‌های مسیر و ارزیابی ─────

interface RouteRef {
  cdn: Cdn;
  proto: Proto;
  port: number;
  path: string;
  required: boolean;
}

/** همه‌ی پروتکل‌های قابل‌تست یک CDN؛ فقط پروتکل‌های روشن در تصمیم سلامت و سوئیچ لازم‌اند. */
function routesForCdn(b: BridgeRow, cdn: Cdn): RouteRef[] {
  const d = b.cdn.providers[cdn];
  if (!d?.enabled || !(d.domain || d.host || d.sni)) return [];
  const out: RouteRef[] = [];
  for (const proto of PROTOS) {
    const ps = b.cdn.protocols[proto];
    if (!ps?.port || !ps?.path) continue;
    out.push({ cdn, proto, port: ps.port, path: ps.path, required: !!ps.enabled });
  }
  return out;
}

function requiredProtos(routes: RouteRef[]): Proto[] {
  return routes.filter((x) => x.required).map((x) => x.proto);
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

function pendingRoutes(b: BridgeRow, cdn: Cdn, note = "در حال سنجش"): CleanRouteHealth[] {
  return routesForCdn(b, cdn).map((r) => ({
    cdn,
    proto: r.proto,
    ok: null,
    latencyMs: null,
    code: 0,
    note: r.required ? note : "پروتکل خاموش",
  }));
}

function disabledState(b: BridgeRow, cdn: Cdn, activeIp: string): CleanIpHealth {
  const now = Date.now();
  return {
    cdn,
    ip: activeIp,
    ok: false,
    latencyMs: null,
    code: 0,
    fails: 0,
    highs: 0,
    checkedAt: now,
    lastSwitchAt: 0,
    note: "این CDN خاموش است",
    routes: routesForCdn(b, cdn).map((r) => ({ cdn, proto: r.proto, ok: null, latencyMs: null, code: 0, note: "CDN خاموش" })),
  };
}

interface EvalBest {
  ip: string;
  ms: number;
  code: number;
  cdn: Cdn;
}

/** بدترین (بیشترین) پینگ یک IP ذخیره‌شده برای پروتکل‌های روشن این CDN؛ نامعتبر = null. */
function storedScore(x: CleanIpSummary, required: Proto[], maxPing: number): number | null {
  if (!required.length) return null;
  let worst = 0;
  for (const p of required) {
    const ms = x.protocols[p]?.latencyMs;
    if (ms == null || ms > maxPing) return null;
    worst = Math.max(worst, ms);
  }
  return worst;
}

function bestStoredForCdn(cdn: Cdn, summaries: CleanIpSummary[], required: Proto[], maxPing: number): { ip: string; ms: number; code: number } | null {
  let best: { ip: string; ms: number; code: number } | null = null;
  for (const x of summaries) {
    if (x.cdn !== cdn) continue;
    const ms = storedScore(x, required, maxPing);
    if (ms === null) continue;
    if (!best || ms < best.ms) best = { ip: x.ip, ms, code: x.code ?? 0 };
  }
  return best;
}

/** ارزیابی کامل یک کاندید فقط روی مسیرهای همین CDN با میانه‌ی ۳ نمونه. */
async function evalCleanCandidate(b: BridgeRow, cdn: Cdn, ip: string, routes: RouteRef[], maxPing: number): Promise<EvalBest | null> {
  if (!routes.length) return null;
  const results = await Promise.all(
    routes.map(async (route) => {
      try {
        const r = await probeProtoEndpoint(withIp(b, cdn, ip), route.proto, route.port, route.path);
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

async function applyActiveIp(
  b: BridgeRow,
  rt: BridgeCleanRt,
  cdn: Cdn,
  from: string,
  best: EvalBest,
  opts: { reason: CleanSwitchInfo["reason"]; rounds: number; note: string },
): Promise<boolean> {
  const crt = rt.cdns[cdn];
  const prevState = crt.state;
  await setCdnCleanState(b.id, cdn, { activeIp: best.ip });
  let res: { ok: boolean };
  try {
    res = await applyConfig();
  } catch {
    res = { ok: false };
  }
  if (!res.ok) {
    await setCdnCleanState(b.id, cdn, { activeIp: from }).catch(() => undefined);
    if (crt.state) crt.state.note = "اعمال سوئیچ ناموفق بود، به IP قبلی برگشت";
    crt.pending = null;
    return false;
  }
  const now = Date.now();
  const info: CleanSwitchInfo = {
    at: now,
    cdn,
    from,
    to: best.ip,
    ms: best.ms,
    fromMs: prevState?.latencyMs ?? null,
    rounds: opts.rounds,
    reason: opts.reason,
    source: opts.reason === "manual" ? "manual" : "auto",
    note: opts.note,
  };
  await saveCleanSwitchInfo(b.id, info).catch(() => undefined);
  crt.lastSwitch = now;
  crt.pending = null;
  const required = routesForCdn(b, cdn).filter((x) => x.required);
  crt.state = {
    cdn,
    ip: best.ip,
    ok: null,
    latencyMs: null,
    code: best.code,
    fails: 0,
    highs: 0,
    checkedAt: now,
    lastSwitchAt: now,
    note: "آی‌پی جایگزین اعمال شد؛ در انتظار ارزیابی نمونه",
    routes: pendingRoutes(b, cdn).map((r) => ({
      ...r,
      note: required.some((q) => q.proto === r.proto) ? "در حال سنجش" : r.note,
    })),
  };
  await addEvent(
    "ok",
    "cleanip",
    `آی‌پی تمیز ${cdn} بریج «${b.name}» به ${best.ip} سوئیچ شد (${best.ms} ms)`,
  ).catch(() => undefined);
  // بلافاصله بعد از پایان همین چرخه، IP جدید با نمونه‌های تازه سنجیده شود.
  rt.again = true;
  return true;
}

async function chooseCandidate(
  b: BridgeRow,
  rt: BridgeCleanRt,
  cdn: Cdn,
  routes: RouteRef[],
  settings: CleanSettings,
  currentIp: string,
  maxPing: number,
): Promise<EvalBest | null> {
  const blocked = await readCleanBlacklist(b.id);
  const summaries = await listCleanIpSummaries();
  const required = requiredProtos(routes);
  const cands = summaries
    .filter((x) => x.cdn === cdn && x.ip !== currentIp && !blocked[`${cdn}:${x.ip}`])
    .map((x) => ({ x, ms: storedScore(x, required, maxPing) }))
    .filter((v): v is { x: CleanIpSummary; ms: number } => v.ms !== null)
    .sort((a, y) => a.ms - y.ms)
    .slice(0, settings.maxCandidates)
    .map((v) => v.x);

  let best: EvalBest | null = null;
  for (const cand of cands) {
    const ev = await evalCleanCandidate(b, cdn, cand.ip, routes.filter((r) => r.required), maxPing);
    if (!ev) {
      await addCleanBlacklist(b.id, cdn, cand.ip, settings.blacklistMin);
      // کاندید ناموفق همان CDN از لیست حذف می‌شود تا دوباره انتخاب نشود.
      await deleteCleanIpRows(cand.ip, cdn).catch(() => undefined);
      continue;
    }
    if (!best || ev.ms < best.ms) best = ev;
  }
  return best;
}

// ───── مانیتور مستقل هر CDN ─────

interface TickContext {
  settings: CleanSettings;
  state: BridgeCleanState;
  maxPing: number;
}

async function tickCdn(b: BridgeRow, rt: BridgeCleanRt, cdn: Cdn, ctx: TickContext): Promise<void> {
  const crt = rt.cdns[cdn];
  const { settings, state, maxPing } = ctx;
  const prov = b.cdn.providers[cdn];
  const routes = routesForCdn(b, cdn);
  const required = routes.filter((x) => x.required);
  let activeIp = state.cdns[cdn].activeIp || "";

  if (!prov?.enabled || !(prov.domain || prov.host || prov.sni)) {
    crt.state = disabledState(b, cdn, activeIp);
    crt.pending = null;
    return;
  }
  if (!required.length) {
    crt.state = {
      cdn,
      ip: activeIp,
      ok: null,
      latencyMs: null,
      code: 0,
      fails: 0,
      highs: 0,
      checkedAt: Date.now(),
      lastSwitchAt: crt.lastSwitch,
      note: "هیچ پروتکل فعالی برای این CDN وجود ندارد",
      routes: routes.map((r) => ({ cdn, proto: r.proto, ok: null, latencyMs: null, code: 0, note: "پروتکل خاموش" })),
    };
    crt.pending = null;
    return;
  }

  // اگر هنوز IP فعالی برای این CDN نیست، سریع‌ترین IP ذخیره‌شده‌ی همان CDN جایگزین و اعمال می‌شود.
  if (!activeIp) {
    const summaries = await listCleanIpSummaries();
    const picked = bestStoredForCdn(cdn, summaries, requiredProtos(routes), maxPing);
    if (!picked) {
      crt.state = {
        cdn,
        ip: "",
        ok: false,
        latencyMs: null,
        code: 0,
        fails: 0,
        highs: 0,
        checkedAt: Date.now(),
        lastSwitchAt: crt.lastSwitch,
        note: "هنوز آی‌پی تمیزی برای این CDN اسکن نشده است",
        routes: pendingRoutes(b, cdn, "بدون آی‌پی"),
      };
      crt.pending = null;
      return;
    }
    await applyActiveIp(b, rt, cdn, "", { ip: picked.ip, ms: picked.ms, code: picked.code, cdn }, {
      reason: "initial",
      rounds: 1,
      note: `${picked.ip} با میانه‌ی ۳ نمونه ${picked.ms} ms انتخاب شد.`,
    });
    return;
  }

  // فقط پروتکل‌های روشن همین CDN را تست کن؛ تست پروتکل خاموش فقط مصرف منابع است.
  const routeResults = await Promise.all(
    routes.filter((route) => route.required).map(async (route): Promise<CleanRouteHealth> => {
      const res = await probeRoute(b, route, activeIp);
      return {
        cdn,
        proto: route.proto,
        ok: res.ok && res.ms !== null,
        latencyMs: res.ms,
        code: res.code ?? 0,
        note: res.ok ? "" : res.blocked ? "چالش امنیتی CDN" : route.required ? "قطع" : "پروتکل خاموش",
      };
    }),
  );
  for (const route of routes) {
    if (!route.required) routeResults.push({ cdn, proto: route.proto, ok: null, latencyMs: null, code: 0, note: "پروتکل خاموش" });
  }
  const reqResults = routeResults.filter((r) => required.some((q) => q.proto === r.proto));
  const okAll = reqResults.length > 0 && reqResults.every((x) => x.ok === true && x.latencyMs !== null);
  const maxRouteMs = okAll ? Math.max(0, ...reqResults.map((x) => x.latencyMs ?? 0)) : null;
  const high = okAll && maxRouteMs !== null && maxRouteMs > maxPing;
  const prev = crt.state;
  const sameIp = prev?.ip === activeIp;
  const st: CleanIpHealth = {
    cdn,
    ip: activeIp,
    ok: okAll,
    latencyMs: maxRouteMs,
    code: reqResults.find((x) => x.ok !== true)?.code ?? reqResults[0]?.code ?? 0,
    fails: okAll ? 0 : (sameIp ? prev?.fails ?? 0 : 0) + 1,
    highs: high ? (sameIp ? prev?.highs ?? 0 : 0) + 1 : 0,
    checkedAt: Date.now(),
    lastSwitchAt: crt.lastSwitch,
    note: !okAll
      ? reqResults.some((x) => x.code === 403 || x.code === 429) ? "چالش امنیتی CDN" : "قطع"
      : high
        ? `تأخیر بالا (${maxRouteMs} ms)`
        : "آی‌پی فعال این CDN سالم است",
    routes: routeResults,
  };
  crt.state = st;

  const dead = st.fails >= DOWN_FAILS;
  const highStreak = st.highs >= HIGH_STREAK;

  if (!okAll) {
    if (st.fails >= DOWN_FAILS) {
      // IP قطع‌شده فقط از لیست همین CDN حذف می‌شود.
      await deleteCleanIpRows(activeIp, cdn).catch(() => undefined);
    }
    crt.pending = null;
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
  }

  if (!state.auto) {
    crt.pending = null;
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }

  // در بازه‌ی cooldown فقط قطع کامل IP اجازه‌ی سوئیچ فوری می‌دهد.
  if (!dead && settings.cooldownMin > 0 && Date.now() - crt.lastSwitch < settings.cooldownMin * 60_000) {
    if (highStreak) st.note = `تغییر لازم است؛ تا ${settings.cooldownMin} دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل IP.`;
    crt.pending = null;
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }

  // IP سالم است و زمان سوئیچ نیست: تست کاندیدهای اضافه هر ۳ دقیقه کافی است.
  // در قطعی/تأخیر بالا بدون این محدودیت ادامه می‌دهیم تا سوئیچ فوری انجام شود.
  const healthPressure = dead || highStreak;
  if (!healthPressure && Date.now() - crt.lastCandidateAt < CANDIDATE_SCAN_MS) {
    if (crt.pending) {
      st.pendingIp = crt.pending.ip;
      st.pendingRounds = crt.pending.rounds;
    }
    return;
  }
  crt.lastCandidateAt = Date.now();

  const best = await chooseCandidate(b, rt, cdn, routes, settings, activeIp, maxPing);
  if (!best) {
    st.note = "هیچ جایگزین سالمی برای این CDN پیدا نشد";
    crt.pending = null;
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }

  const curMs = st.latencyMs;
  const better = settings.betterPct / 100;
  const enough = dead || highStreak || curMs === null || (best.ms <= curMs * (1 - better) && curMs - best.ms >= settings.minGainMs);
  if (!enough) {
    st.note = `${best.ip} (میانه‌ی ۳ نمونه: ${best.ms} ms) به‌اندازه‌ی کافی از ${activeIp} (${curMs ?? "—"} ms) سریع‌تر نیست (حداقل ${settings.betterPct}٪ و ${settings.minGainMs} ms).`;
    crt.pending = null;
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }

  const rounds = crt.pending?.ip === best.ip ? crt.pending.rounds + 1 : 1;
  crt.pending = { ip: best.ip, rounds };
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
  await applyActiveIp(b, rt, cdn, activeIp, best, {
    reason: dead ? "down" : highStreak ? "high" : "better",
    rounds,
    note: `سوئیچ خودکار ${CDN_LABEL[cdn]} به ${best.ip} (${best.ms} ms) — ${evalNote}`,
  });
}

async function tickBridge(b: BridgeRow, only?: Cdn[]): Promise<void> {
  const rt = rtOf(b.id);
  if (rt.busy) {
    rt.again = true;
    return;
  }
  rt.busy = true;
  try {
    const info = await getCleanSwitchInfo(b.id);
    for (const c of CDNS) {
      const at = info[c]?.at ?? 0;
      if (at > rt.cdns[c].lastSwitch) rt.cdns[c].lastSwitch = at;
      const st = rt.cdns[c].state;
      if (st && !st.lastSwitchAt) st.lastSwitchAt = rt.cdns[c].lastSwitch;
    }
    const targets = only?.length ? only : CDNS;
    const ctx: TickContext = {
      settings: await getCleanSettings(b.id),
      state: await getBridgeCleanState(b.id),
      maxPing: await getCleanMaxPing(),
    };
    for (const c of targets) await tickCdn(b, rt, c, ctx).catch(() => undefined);
  } finally {
    rt.busy = false;
    if (rt.again) {
      rt.again = false;
      setTimeout(() => void tickBridge(b), 80);
    }
  }
}

export async function cleanTick(): Promise<void> {
  if (g.__winnetCleanMonRun) return;
  g.__winnetCleanMonRun = true;
  try {
    const cfg = await getConfig();
    // مانیتور و سوئیچ آی‌پی تمیز فقط وظیفه‌ی سرور خارج (بریج) است؛ روی پورتال کاری نکن.
    if (cfg.role !== "kharej") return;
    const rows = await listBridges();
    const alive = new Set(rows.map((x) => x.id));
    for (const k of [...RT.keys()]) if (!alive.has(k)) RT.delete(k);
    for (const b of rows) await tickBridge(b).catch(() => undefined);
  } catch (e) {
    addEvent("warn", "cleanip", `مانیتور آی‌پی تمیز ناموفق بود: ${(e as Error).message}`).catch(() => undefined);
  } finally {
    g.__winnetCleanMonRun = false;
  }
}

/** ارزیابی فوری یک بریج (یا فقط یک CDN مشخص)؛ معمولاً به‌صورت background صدا زده می‌شود. */
export async function cleanTickFor(bid: string, cdns?: Cdn[]): Promise<void> {
  const b = (await listBridges()).find((x) => x.id === bid);
  if (b) await tickBridge(b, cdns).catch(() => undefined);
}

/**
 * بعد از سوئیچ CDN، انتخاب دستی CDN، روشن‌شدن CDN یا تغییر IP دستی:
 * اگر CDN آی‌پی فعال ندارد، سریع‌ترین IP ذخیره‌شده‌ی همان CDN را جایگزین و اعمال می‌کند،
 * وضعیت را «در حال سنجش نمونه» می‌گذارد و ارزیابی را در پس‌زمینه شروع می‌کند.
 */
export async function handleCdnSelectionChanged(bid: string, cdns?: Cdn[]): Promise<void> {
  const b = await getBridge(bid);
  if (!b) return;
  const mon = await getBridgeMon(bid);
  const state = await getBridgeCleanState(bid);
  const maxPing = await getCleanMaxPing();
  const summaries = await listCleanIpSummaries();
  const requested = cdns?.length ? cdns : CDNS.filter((c) => b.cdn.providers[c]?.enabled && !mon.cdnOverride.includes(c));
  const rt = rtOf(bid);
  // CDNهای خاموش‌شده بلافاصله در کارت خودشان «خاموش» نمایش داده شوند.
  for (const cdn of requested) {
    const d = b.cdn.providers[cdn];
    if (!d?.enabled || !(d.domain || d.host || d.sni)) {
      rt.cdns[cdn].state = disabledState(b, cdn, state.cdns[cdn].activeIp || "");
      rt.cdns[cdn].pending = null;
    }
  }
  const targets = requested.filter((c) => {
    const d = b.cdn.providers[c];
    return !!d?.enabled && !!(d.domain || d.host || d.sni);
  });
  if (!targets.length) return;
  let stateChanged = false;

  for (const cdn of targets) {
    const crt = rt.cdns[cdn];
    const routes = routesForCdn(b, cdn);
    const required = requiredProtos(routes);
    let ip = state.cdns[cdn].activeIp || "";
    if (!ip && required.length) {
      // ابتدا IP معتبر از همان CDN؛ اگر نبود، سریع‌ترین گزینه‌ی ذخیره‌شده‌ی همان CDN جایگزین می‌شود.
      const picked = bestStoredForCdn(cdn, summaries, required, maxPing);
      if (picked) {
        ip = picked.ip;
        state.cdns[cdn].activeIp = ip;
        await setCdnCleanState(bid, cdn, { activeIp: ip });
        stateChanged = true;
        await saveCleanSwitchInfo(bid, {
          at: Date.now(),
          cdn,
          from: "",
          to: ip,
          ms: picked.ms,
          reason: "initial",
          source: "auto",
          note: `${ip} با میانه‌ی ۳ نمونه ${picked.ms} ms برای ${CDN_LABEL[cdn]} انتخاب شد؛ در انتظار ارزیابی نمونه.`,
        }).catch(() => undefined);
      }
    }
    crt.pending = null;
    crt.lastCandidateAt = 0;
    crt.state = {
      cdn,
      ip,
      ok: null,
      latencyMs: null,
      code: 0,
      fails: 0,
      highs: 0,
      checkedAt: Date.now(),
      lastSwitchAt: crt.lastSwitch,
      note: ip ? "در حال سنجش نمونه‌های جدید..." : "هنوز آی‌پی تمیزی برای این CDN اسکن نشده است",
      routes: pendingRoutes(b, cdn, ip ? "در حال سنجش" : "بدون آی‌پی"),
    };
    // اگر هنوز IP فعالی نداشت و چیزی پیدا نشد، مانیتور در چرخه‌ی بعدی جایگزین را انتخاب می‌کند.
  }

  if (stateChanged) {
    await applyConfig().catch(() => undefined);
  }
  void cleanTickFor(bid, targets);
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
