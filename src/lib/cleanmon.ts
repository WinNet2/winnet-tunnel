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
const MIN_SWITCH_MS = 600_000;
const MAX_CANDIDATES = 5;
const BETTER = 0.8;
const MIN_GAIN_MS = 10;
const CONFIRM_N = 3;

const AUTO_KEY = (bid: string) => `cipauto:${bid}`;
const LAST_KEY = (bid: string) => `ciplast:${bid}`;
const INFO_KEY = (bid: string) => `cipinfo:${bid}`;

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
      tasks.push(checkOne(b, c, p, ip, autoOn, rt.lastSwitches.get(key) ?? 0));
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
  const curDead = st.fails >= DOWN_FAILS;
  const curHigh = st.highs >= HIGH_STREAK;
  if (!curDead && !curHigh) {
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    return;
  }
  if (!curDead && Date.now() - st.lastSwitchAt < MIN_SWITCH_MS) {
    st.note = "تغییر لازم است؛ تا ۱۰ دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل IP.";
    rt.pending.delete(key);
    return;
  }

  await autoSwitch(b, cdn, proto, ip, st, curDead);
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
): Promise<void> {
  const key = `${cdn}:${proto}`;
  const rt = rtOf(b.id);
  const all = await listCleanIps(cdn, proto);
  const cands = all
    .filter((x) => x.ip !== currentIp && x.latencyMs != null)
    .slice(0, MAX_CANDIDATES);

  if (!cands.length) {
    st.note = "آی‌پی جایگزینی موجود نیست";
    rt.pending.delete(key);
    st.pendingIp = undefined;
    st.pendingRounds = undefined;
    st.fails = 0;
    st.highs = 0;
    return;
  }

  // Evaluate candidates with the same stable method as protocol probing:
  // one warm-up + three HTTP/1.1 samples, median. The best healthy candidate
  // must also be meaningfully faster than the current IP (20% + 10 ms).
  let best: { ip: string; ms: number; code: number } | null = null;
  for (const cand of cands) {
    const r = await evalCleanCandidate(b, cdn, proto, cand.ip);
    if (!r.ok || r.ms === null) continue;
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
  const enough = dead || curMs === null || (best.ms < curMs * BETTER && curMs - best.ms >= MIN_GAIN_MS);
  if (!enough) {
    st.note = `${best.ip} (میانه‌ی ۳ نمونه: ${best.ms} ms) به‌اندازه‌ی کافی از ${currentIp} (${curMs ?? "—"} ms) سریع‌تر نیست (حداقل ۲۰٪ و ${MIN_GAIN_MS} ms).`;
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
  const need = dead ? 1 : CONFIRM_N;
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
