import { probeEndpoint, probeProtoEndpoint } from "./netmon";
import { addEvent, deleteSetting, getBridge, getSetting, listBridges, setSetting, type BridgeRow } from "./store";
import { getCleanIpMap, listCleanIps, setBridgeCleanIp, upsertCleanIp } from "./cleanips";
import { applyConfig } from "./apply";
import { CDNS, PROTOS, type Cdn, type DomainSet, type Proto } from "./types";

export interface CleanIpHealth {
  cdn: Cdn;
  proto: Proto;
  ip: string;
  ok: boolean | null;
  latencyMs: number | null;
  code: number;
  fails: number;
  highs: number;
  checkedAt: number;
  lastSwitchAt: number;
  note: string;
  /** Candidate currently being confirmed (auto-switch round-based decision). */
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

/** Manual pins per CDN/protocol: while true, automatic switching never moves that route. */
export type CleanLockMap = Partial<Record<Cdn, Partial<Record<Proto, boolean>>>>;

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

/** نقشه‌ی سوئیچ خودکار فعال برای هر (CDN، پروتکل). */
export type CleanAutoMap = Partial<Record<Cdn, Partial<Record<Proto, boolean>>>>;

interface BridgeCleanRt {
  states: Map<string, CleanIpHealth>;
  lastTick: number;
  lastSwitches: Map<string, number>;
  pending: Map<string, { cand: string; rounds: number }>;
}

const g = globalThis as typeof globalThis & {
  __winnetCleanRt?: Map<string, BridgeCleanRt>;
  __winnetCleanMonTimer?: ReturnType<typeof setInterval>;
  __winnetCleanMonRun?: boolean;
  __winnetCleanLastPending?: Map<string, Promise<void>>;
};

const RT: Map<string, BridgeCleanRt> = (g.__winnetCleanRt ??= new Map());
const LAST_PENDING: Map<string, Promise<void>> = (g.__winnetCleanLastPending ??= new Map());

const TICK_MS = 30_000;
const HIGH_MS = 1200;
const DOWN_FAILS = 2;
const HIGH_STREAK = 3;

const AUTO_KEY = (bid: string) => `cipauto:${bid}`;
const LAST_KEY = (bid: string) => `ciplast:${bid}`;
const INFO_KEY = (bid: string) => `cipinfo:${bid}`;
const SETTINGS_KEY = (bid: string) => `cipconf:${bid}`;
const LOCK_KEY = (bid: string) => `ciplock:${bid}`;
const BLACK_KEY = (bid: string) => `cipblack:${bid}`;

export interface CleanSwitchInfo {
  at: number;
  from: string;
  to: string;
  ms: number | null;
  /** Latency of the previous IP when the switch was decided. */
  fromMs?: number | null;
  rounds?: number;
  reason?: "down" | "high" | "better" | "manual" | "legacy";
  source?: "auto" | "manual" | "legacy";
  /** Persian evaluation sentence; translated at display time. */
  note?: string;
}

export async function getCleanSwitchInfo(bid: string): Promise<Record<string, CleanSwitchInfo>> {
  const raw = await getSetting<unknown>(INFO_KEY(bid), {});
  const out = raw && typeof raw === "object" ? { ...(raw as Record<string, CleanSwitchInfo>) } : {};
  // Older versions persisted only the switch timestamp. Expose it too so the
  // panel never says “no switch yet” when a switch really happened before an update.
  const last = await readLastSwitches(bid);
  for (const [key, at] of Object.entries(last)) {
    if (!out[key] || !out[key].at || at > out[key].at) {
      out[key] = { ...(out[key] ?? { from: "", to: "", ms: null }), at, source: "legacy", reason: "legacy" };
    }
  }
  return out;
}

/** Persist the evaluation result of an automatic or manual clean-IP change. */
export async function saveCleanSwitchInfo(bid: string, key: string, info: CleanSwitchInfo): Promise<void> {
  const all = await getCleanSwitchInfo(bid);
  all[key] = info;
  await setSetting(INFO_KEY(bid), all);
  // Manual picks count as the latest change too, so auto-switch respects the
  // same 10-minute cooldown and the UI has a consistent last-switch timestamp.
  const last = await readLastSwitches(bid);
  if (!last[key] || info.at > last[key]) {
    last[key] = info.at;
    await setSetting(LAST_KEY(bid), last);
  }
}

// ───── زمان آخرین سوئیچ خودکار (ذخیره‌شده در دیتابیس) ─────

async function readLastSwitches(bid: string): Promise<Record<string, number>> {
  const raw = await getSetting<unknown>(LAST_KEY(bid), {});
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}

function saveLastSwitch(bid: string, key: string, at: number): Promise<void> {
  const prev = LAST_PENDING.get(bid) ?? Promise.resolve();
  const next = prev
    .then(async () => {
      const cur = await readLastSwitches(bid);
      cur[key] = at;
      await setSetting(LAST_KEY(bid), cur);
    })
    .catch(() => undefined);
  LAST_PENDING.set(bid, next);
  return next;
}

// ───── تنظیم سوئیچ خودکار ─────

export async function getCleanAutoMap(bid: string): Promise<CleanAutoMap> {
  const raw = await getSetting<unknown>(AUTO_KEY(bid), {});
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: CleanAutoMap = {};
  for (const c of CDNS) {
    const sub = o[c];
    if (!sub || typeof sub !== "object") continue;
    const m: Partial<Record<Proto, boolean>> = {};
    for (const p of PROTOS) {
      const v = (sub as Record<string, unknown>)[p];
      if (v === true) m[p] = true;
    }
    if (Object.keys(m).length) out[c] = m;
  }
  return out;
}

export async function setCleanAuto(bid: string, cdn: Cdn, proto: Proto, on: boolean): Promise<void> {
  const cur = await getCleanAutoMap(bid);
  const next: CleanAutoMap = { ...cur, [cdn]: { ...(cur[cdn] ?? {}) } };
  const sub = next[cdn] as Partial<Record<Proto, boolean>>;
  if (on) sub[proto] = true;
  else delete sub[proto];
  if (!Object.keys(sub).length) delete next[cdn];
  await setSetting(AUTO_KEY(bid), next);
  // اگر روی یک بریج همه‌ی auto ها خاموش شد، state در حافظه را هم پاک کن
  if (!Object.keys(next).length) RT.delete(bid);
}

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

export async function getCleanLockMap(bid: string): Promise<CleanLockMap> {
  const raw = await getSetting<unknown>(LOCK_KEY(bid), {});
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: CleanLockMap = {};
  for (const c of CDNS) {
    const sub = o[c];
    if (!sub || typeof sub !== "object") continue;
    const m: Partial<Record<Proto, boolean>> = {};
    for (const p of PROTOS) if ((sub as Record<string, unknown>)[p] === true) m[p] = true;
    if (Object.keys(m).length) out[c] = m;
  }
  return out;
}

export async function setCleanLock(bid: string, cdn: Cdn, proto: Proto, on: boolean): Promise<void> {
  const cur = await getCleanLockMap(bid);
  const next: CleanLockMap = { ...cur, [cdn]: { ...(cur[cdn] ?? {}) } };
  const sub = next[cdn] as Partial<Record<Proto, boolean>>;
  if (on) sub[proto] = true;
  else delete sub[proto];
  if (!Object.keys(sub).length) delete next[cdn];
  await setSetting(LOCK_KEY(bid), next);
}

/** Cancel an in-flight confirmation for a route (used by manual pick/lock changes). */
export function clearCleanPending(bid: string, key: string): void {
  const rt = RT.get(bid);
  if (!rt) return;
  rt.pending.delete(key);
  const st = rt.states.get(key);
  if (st) {
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
  }
}

/** Read active temporary-blacklist entries; expired entries are dropped lazily. */
async function readCleanBlacklist(bid: string): Promise<Record<string, number>> {
  const raw = await getSetting<unknown>(BLACK_KEY(bid), {});
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const now = Date.now();
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(src)) if (typeof v === "number" && Number.isFinite(v) && v > now) out[k] = v;
  if (Object.keys(out).length !== Object.keys(src).length) await setSetting(BLACK_KEY(bid), out).catch(() => undefined);
  return out;
}

async function addCleanBlacklist(bid: string, key: string, ip: string, minutes: number): Promise<void> {
  if (minutes <= 0) return;
  const list = await readCleanBlacklist(bid);
  list[`${key}:${ip}`] = Date.now() + minutes * 60_000;
  await setSetting(BLACK_KEY(bid), list).catch(() => undefined);
}

export async function getCleanBlacklistCount(bid: string): Promise<number> {
  return Object.keys(await readCleanBlacklist(bid)).length;
}

export async function clearCleanBlacklist(bid: string): Promise<void> {
  await deleteSetting(BLACK_KEY(bid));
}

export async function deleteCleanAuto(bid: string): Promise<void> {
  await deleteSetting(AUTO_KEY(bid));
  await deleteSetting(LAST_KEY(bid)).catch(() => {});
  RT.delete(bid);
}

export function dropCleanRt(bid: string) {
  RT.delete(bid);
}

// ───── وضعیت زنده ─────

export function cleanStatesOf(bid: string): CleanIpHealth[] {
  const rt = RT.get(bid);
  if (!rt) return [];
  return [...rt.states.values()].map((s) => {
    if (s.lastSwitchAt) return s;
    const t = rt.lastSwitches.get(`${s.cdn}:${s.proto}`);
    return t ? { ...s, lastSwitchAt: t } : s;
  });
}

export function allCleanStates(): (CleanIpHealth & { bridgeId: string })[] {
  return [...RT.entries()].flatMap(([bid, rt]) =>
    [...rt.states.values()].map((s) => {
      const t = s.lastSwitchAt || rt.lastSwitches.get(`${s.cdn}:${s.proto}`) || 0;
      return { ...s, lastSwitchAt: t, bridgeId: bid };
    }),
  );
}

function rtOf(bid: string): BridgeCleanRt {
  let r = RT.get(bid);
  if (!r) {
    r = { states: new Map(), lastTick: 0, lastSwitches: new Map(), pending: new Map() };
    RT.set(bid, r);
  }
  return r;
}

// ───── مانیتور ─────

export async function cleanTick(): Promise<void> {
  if (g.__winnetCleanMonRun) return;
  g.__winnetCleanMonRun = true;
  try {
    const rows = await listBridges();
    const alive = new Set(rows.map((r) => r.id));
    for (const k of [...RT.keys()]) if (!alive.has(k)) RT.delete(k);
    for (const b of rows) {
      const auto = await getCleanAutoMap(b.id);
      await tickBridge(b, auto);
    }
  } catch (e) {
    addEvent("warn", "cleanip", `مانیتور آی‌پی تمیز ناموفق بود: ${(e as Error).message}`).catch(() => {});
  } finally {
    g.__winnetCleanMonRun = false;
  }
}

async function tickBridge(b: BridgeRow, auto: CleanAutoMap): Promise<void> {
  const map = await getCleanIpMap(b.id);
  const rt = rtOf(b.id);
  const settings = await getCleanSettings(b.id);
  const locks = await getCleanLockMap(b.id);
  const persisted = await readLastSwitches(b.id);
  for (const [k, v] of Object.entries(persisted)) {
    const cur = rt.lastSwitches.get(k) ?? 0;
    if (v > cur) rt.lastSwitches.set(k, v);
  }
  const tasks: Promise<void>[] = [];
  const keys = new Set<string>();

  for (const c of CDNS) {
    for (const p of PROTOS) {
      const ip = map[c]?.[p];
      if (!ip) continue;
      const key = `${c}:${p}`;
      keys.add(key);
      const autoOn = !!auto[c]?.[p];
      tasks.push(checkOne(b, c, p, ip, autoOn, rt.lastSwitches.get(key) ?? 0, !!locks[c]?.[p], settings));
    }
  }
  for (const k of [...rt.states.keys()]) {
    if (!keys.has(k)) rt.states.delete(k);
  }
  await Promise.all(tasks);
  rt.lastTick = Date.now();
}

async function checkOne(
  b: BridgeRow,
  cdn: Cdn,
  proto: Proto,
  ip: string,
  autoOn: boolean,
  persistedLastSwitch: number,
  locked: boolean,
  settings: CleanSettings,
): Promise<void> {
  const key = `${cdn}:${proto}`;
  const rt = rtOf(b.id);
  const st: CleanIpHealth = rt.states.get(key) ?? {
    cdn, proto, ip,
    ok: null, latencyMs: null, code: 0,
    fails: 0, highs: 0,
    checkedAt: 0, lastSwitchAt: 0, note: "",
  };
  if (!st.lastSwitchAt && persistedLastSwitch) st.lastSwitchAt = persistedLastSwitch;
  if (st.ip !== ip) {
    st.ip = ip;
    st.fails = 0;
    st.highs = 0;
    st.ok = null;
    st.latencyMs = null;
    st.code = 0;
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
  }

  const ps = b.cdn.protocols[proto];
  const prov = b.cdn.providers[cdn];
  if (!ps?.enabled || !prov?.domain) {
    st.ok = false;
    st.note = "پروتکل/دامنه غیرفعال";
    st.checkedAt = Date.now();
    rt.states.set(key, st);
    return;
  }

  const dd: DomainSet = {
    ...prov,
    address: ip,
    host: prov.host || prov.domain,
    sni: prov.sni || prov.domain,
  };

  let r: { ok: boolean; ms: number | null; code: number } | null = null;
  try {
    r = await probeEndpoint(dd, proto, ps.port, ps.path);
  } catch {
    r = null;
  }
  st.checkedAt = Date.now();

  if (!r || !r.ok || r.ms === null) {
    st.ok = false;
    st.fails++;
    st.highs = 0;
    st.code = r?.code ?? 0;
    st.latencyMs = r?.ms ?? null;
    st.note = "قطع";
    rt.states.set(key, st);
  } else {
    st.ok = true;
    st.fails = 0;
    st.code = r.code;
    st.latencyMs = r.ms;
    if (r.ms > HIGH_MS) {
      st.highs++;
      st.note = `تأخیر بالا (${r.ms} ms)`;
    } else {
      st.highs = 0;
      st.note = "";
      upsertCleanIp(ip, cdn, proto, r.ms, r.code).catch(() => {});
    }
    rt.states.set(key, st);
  }

  if (!autoOn) {
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }
  if (locked) {
    // Manual pin: keep monitoring health, but never move this route.
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }
  const curDead = st.fails >= DOWN_FAILS;
  const curHigh = st.highs >= HIGH_STREAK;
  if (!curDead && !curHigh) {
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }
  if (!curDead && settings.cooldownMin > 0 && Date.now() - st.lastSwitchAt < settings.cooldownMin * 60_000) {
    st.note = `تغییر لازم است؛ تا ${settings.cooldownMin} دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل IP.`;
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }

  await autoSwitch(b, cdn, proto, ip, st, curDead, settings);
}

async function evalCleanCandidate(b: BridgeRow, cdn: Cdn, proto: Proto, ip: string): Promise<{ ok: boolean; ms: number | null; code: number }> {
  const prov = b.cdn.providers[cdn];
  const ps = b.cdn.protocols[proto];
  const dd: DomainSet = {
    ...prov,
    address: ip,
    host: prov.host || prov.domain,
    sni: prov.sni || prov.domain,
  };
  try {
    const r = await probeProtoEndpoint(dd, proto, ps.port, ps.path);
    return { ok: r.ok && r.ms !== null && r.ms <= HIGH_MS, ms: r.ms, code: r.code };
  } catch {
    return { ok: false, ms: null, code: 0 };
  }
}

async function autoSwitch(
  b: BridgeRow,
  cdn: Cdn,
  proto: Proto,
  currentIp: string,
  st: CleanIpHealth,
  dead: boolean,
  settings: CleanSettings,
): Promise<void> {
  const key = `${cdn}:${proto}`;
  const rt = rtOf(b.id);
  const blocked = await readCleanBlacklist(b.id);
  const all = await listCleanIps(cdn, proto);
  const eligible = all.filter((x) => x.ip !== currentIp && x.latencyMs != null);
  const cands = eligible.filter((x) => !blocked[`${key}:${x.ip}`]).slice(0, settings.maxCandidates);

  if (!cands.length) {
    st.note = eligible.length ? "همه‌ی کاندیدهای موجود موقتاً در لیست سیاه هستند" : "آی‌پی جایگزینی موجود نیست";
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    st.fails = 0;
    st.highs = 0;
    return;
  }

  // Evaluate candidates with the same stable method as protocol probing:
  // one warm-up + three HTTP/1.1 samples, median. The best healthy candidate
  // must also be meaningfully faster than the current IP (settings.betterPct + minGainMs).
  let best: { ip: string; ms: number; code: number } | null = null;
  for (const cand of cands) {
    const r = await evalCleanCandidate(b, cdn, proto, cand.ip);
    if (!r.ok || r.ms === null) {
      await addCleanBlacklist(b.id, key, cand.ip, settings.blacklistMin);
      continue;
    }
    if (!best || r.ms < best.ms) best = { ip: cand.ip, ms: r.ms, code: r.code };
  }

  if (!best) {
    st.note = "هیچ جایگزین سالمی پیدا نشد";
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    st.fails = 0;
    st.highs = 0;
    return;
  }

  const curMs = st.latencyMs;
  const better = settings.betterPct / 100;
  const enough = dead || curMs === null || (best.ms <= curMs * (1 - better) && curMs - best.ms >= settings.minGainMs);
  if (!enough) {
    st.note = `${best.ip} (میانه‌ی ۳ نمونه: ${best.ms} ms) به‌اندازه‌ی کافی از ${currentIp} (${curMs ?? "—"} ms) سریع‌تر نیست (حداقل ${settings.betterPct}٪ و ${settings.minGainMs} ms).`;
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }

  // The streak belongs to the route, not to a specific candidate: changing the
  // winning candidate does not reset confirmation. It resets only when no
  // candidate qualifies (above) or the current IP is healthy again.
  const rounds = (rt.pending.get(key)?.rounds ?? 0) + 1;
  rt.pending.set(key, { cand: best.ip, rounds });
  const need = dead ? 1 : settings.confirmRounds;
  if (rounds < need) {
    st.pendingIp = best.ip;
    st.pendingRounds = rounds;
    st.note = `${best.ip} (میانه‌ی ۳ نمونه: ${best.ms} ms) از ${currentIp} (${curMs ?? "قطع"}) بهتر است؛ تأیید ${rounds} از ${need} راند.`;
    return;
  }

  await setBridgeCleanIp(b.id, cdn, proto, best.ip);
  let res: { ok: boolean };
  try {
    res = await applyConfig();
  } catch {
    res = { ok: false };
  }
  if (!res.ok) {
    await setBridgeCleanIp(b.id, cdn, proto, currentIp).catch(() => {});
    st.note = "اعمال سوئیچ ناموفق بود، به IP قبلی برگشت";
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }

  const now = Date.now();
  st.ip = best.ip;
  st.fails = 0;
  st.highs = 0;
  st.ok = true;
  st.latencyMs = best.ms;
  st.code = best.code;
  st.lastSwitchAt = now;
  st.pendingIp = undefined;
  st.pendingRounds = undefined;
  const evalNote = dead
    ? `ارزیابی: ${currentIp} قطع بود؛ ${best.ip} با میانه‌ی ۳ نمونه ${best.ms} ms در ${rounds} راند تأیید شد.`
    : `ارزیابی: ${best.ip} با میانه‌ی ۳ نمونه ${best.ms} ms در ${rounds} راند پیاپی از ${currentIp} (${curMs} ms) بهتر بود.`;
  st.note = `سوئیچ خودکار به ${best.ip} (${best.ms} ms) — ${evalNote}`;

  rt.lastSwitches.set(key, now);
  await saveLastSwitch(b.id, key, now).catch(() => {});
  try {
    await saveCleanSwitchInfo(b.id, key, {
      at: now,
      from: currentIp,
      to: best.ip,
      ms: best.ms,
      fromMs: curMs,
      rounds,
      reason: dead ? "down" : "high",
      source: "auto",
      note: evalNote,
    });
  } catch {
    /* state still lives in memory */
  }

  await addEvent(
    "ok",
    "cleanip",
    `آی‌پی تمیز ${cdn}/${proto} بریج «${b.name}» به ${best.ip} سوئیچ شد؛ ${evalNote}`,
  ).catch(() => {});
  rt.pending.delete(key);
}

export function startCleanMon(): void {
  if (g.__winnetCleanMonTimer) return;
  g.__winnetCleanMonTimer = setInterval(() => void cleanTick(), TICK_MS);
}
