import { addEvent, getConfig } from "./store";
import { listExits, type ExitRow } from "./proxies";
import { realDelay } from "./exitping";
import { isLive, serviceInfo, sh, XRAY_BIN } from "./system";
import { STATS_API_PORT } from "./types";
import { STRATEGY_LABEL, exitOutTag } from "./routing";
import {
  balTag,
  dropHealth,
  getHealth,
  healthEntries,
  isDown,
  loadBal,
  normalizeBalancers,
  saveBal,
  setHealth,
  type Balancer,
} from "./balancer";

const FAIL_TO_DOWN = 3;
const OK_TO_UP = 3;
const INTERVAL = 60_000;
/** حداکثر تعداد خروجی که هم‌زمان تست می‌شوند تا پایش دوره‌ای فشار ناگهانی نیاورد. */
const PROBE_CONCURRENCY = 4;
const API = `--server=127.0.0.1:${STATS_API_PORT}`;
/** اگر عضو فعلی تا این مقدار (ms) از بهترین کندتر نباشد، انتخاب فعلی حفظ می‌شود تا نوسان نداشته باشد. */
const PING_STICKY_MS = 10;

interface Store {
  running: boolean;
  timer?: ReturnType<typeof setInterval>;
  note: string;
}
interface OvStore {
  map: Map<string, string>;
  since: number;
}
interface AutoStore {
  /** بالانسر -> خروجی‌ای که پنل برای least ping / least load به هسته داده است */
  target: Map<string, string>;
  /** خروجی -> تعداد اتصال زنده‌ی فعلی */
  conns: Map<string, number>;
}

const g = globalThis as typeof globalThis & {
  __winnetExitMon?: Store;
  __winnetExitOv?: OvStore;
  __winnetExitAuto?: AutoStore;
};
const S: Store = (g.__winnetExitMon ??= { running: false, note: "" });
/** Override دستی فقط در حافظه است: balId -> exitId. since زمان آخرین تنظیم روی هسته است. */
const OVS: OvStore = (g.__winnetExitOv ??= { map: new Map(), since: 0 });
const AU: AutoStore = (g.__winnetExitAuto ??= { target: new Map(), conns: new Map() });

export const getExitNote = (): string => S.note;

/** Override دستی فعلی یک بالانسر؛ null یعنی انتخاب دستی نداریم. */
export const getOverride = (balId: string): string | null => OVS.map.get(balId) ?? null;

/** خروجی‌ای که الان ترافیک جدید بالانسر به آن می‌رود (دستی یا خودکار)؛ null یعنی هنوز هسته انتخابی ندارد. */
export const getActiveTarget = (balId: string): string | null => OVS.map.get(balId) ?? AU.target.get(balId) ?? null;

/** تعداد اتصال زنده‌ی فعلی یک خروجی (از آخرین تیک). */
export const getConnCount = (exitId: string): number => AU.conns.get(exitId) ?? 0;

/** حذف Overrideهایی که دیگر معتبر نیستند (عضو حذف شده، خاموش، یا بالانسر پاک شده). */
function pruneOverrides(list: Balancer[], rows: ExitRow[]) {
  const on = new Set(rows.filter((r) => r.enabled).map((r) => r.id));
  for (const [balId, exitId] of [...OVS.map]) {
    const b = list.find((x) => x.id === balId);
    if (!b || !b.members.includes(exitId) || !on.has(exitId)) OVS.map.delete(balId);
  }
}

/** حذف انتخاب‌های خودکار نامعتبر (بالانسر پاک شده، عضو حذف یا خاموش شده). */
function pruneAuto(list: Balancer[], rows: ExitRow[]) {
  const on = new Set(rows.filter((r) => r.enabled).map((r) => r.id));
  for (const [balId, exitId] of [...AU.target]) {
    const b = list.find((x) => x.id === balId);
    if (!b || !b.members.includes(exitId) || !on.has(exitId)) AU.target.delete(balId);
  }
}

/**
 * پاک‌کردن Override/انتخاب خودکار اگر هسته بعد از تنظیم آن ری‌استارت شده باشد.
 * بعد از هر اعمال (که Xray را ری‌استارت می‌کند) و در هر تیک صدا زده می‌شود.
 */
export async function syncOverrides(): Promise<void> {
  if ((!OVS.map.size && !AU.target.size) || !isLive()) return;
  const info = await serviceInfo();
  if (info.startedAt && info.startedAt > OVS.since) {
    OVS.map.clear();
    AU.target.clear();
    OVS.since = Date.now();
    await addEvent("info", "exit", "انتخاب‌های بالانسرها با ری‌استارت هسته پاک شد");
  }
}

/** ذخیره‌ی لیست بالانسرها (نام، استراتژی، اعضا، فالبک). */
export async function saveExitMonCfg(input: { list: Balancer[] }) {
  const rows = await listExits();
  const list = normalizeBalancers(input.list, rows);
  await saveBal({ list });
  pruneOverrides(list, rows);
  pruneAuto(list, rows);
}

/**
 * تنظیم یا لغو Override روی هسته.
 * تنظیم: xray api bo --server=... -b <tag> <outboundTag>
 * لغو:   xray api bo --server=... -b <tag> -r
 */
async function coreOverride(balId: string, exitId: string | null): Promise<string | null> {
  if (!isLive()) return null;
  const tag = balTag(balId);
  const cmd = exitId
    ? `${XRAY_BIN} api bo ${API} -b "${tag}" "${exitOutTag(exitId)}" 2>&1`
    : `${XRAY_BIN} api bo ${API} -b "${tag}" -r 2>&1`;
  const r = await sh(cmd, 15000);
  if (r.code === 0) return null;
  return (r.stdout + r.stderr).trim().slice(0, 300) || "تغییر Override در هسته ناموفق بود.";
}

/**
 * اعمال مجدد Overrideهای ذخیره‌شده روی هسته.
 * بعد از تغییر زنده‌ی بالانسرها (که بالانسر را در هسته بازسازی می‌کند) صدا زده می‌شود.
 */
export async function reassertOverrides(): Promise<void> {
  if (!isLive()) return;
  for (const [balId, exitId] of OVS.map) await coreOverride(balId, exitId);
  for (const [balId, exitId] of AU.target) {
    if (OVS.map.has(balId)) continue;
    await coreOverride(balId, exitId);
  }
}

/**
 * انتخاب دستی عضو فعال بالانسر (exitId=null یعنی لغو Override و برگشت به خودکار).
 * خروجی: null یعنی موفق؛ رشته یعنی خطا.
 */
export async function setChosen(balId: string, exitId: string | null): Promise<string | null> {
  const rows = await listExits();
  const list = normalizeBalancers((await loadBal()).list, rows);
  const b = list.find((x) => x.id === balId);
  if (!b) return "بالانسر پیدا نشد.";
  if (exitId !== null && (!b.members.includes(exitId) || !rows.some((r) => r.id === exitId && r.enabled)))
    return "این خروجی عضو فعال همین بالانسر نیست.";

  const prev = OVS.map.get(balId);
  if (exitId) OVS.map.set(balId, exitId);
  else OVS.map.delete(balId);

  const err = await coreOverride(balId, exitId);
  if (err) {
    if (prev) OVS.map.set(balId, prev);
    else OVS.map.delete(balId);
    return err;
  }
  AU.target.delete(balId);
  OVS.since = Date.now();
  await addEvent(
    "info",
    "exit",
    exitId ? `Override بالانسر «${b.name}» روی خروجی دستی تنظیم شد` : `Override بالانسر «${b.name}» لغو شد`,
  );
  return null;
}

/** شمارش اتصال‌های زنده‌ی هر خروجی از روی سوکت‌های TCP به پورت SOCKS همان خروجی. */
async function countConns(rows: ExitRow[]) {
  AU.conns.clear();
  const byPort = new Map<number, string>();
  for (const r of rows) {
    if (!r.enabled) continue;
    byPort.set(r.socksPort, r.id);
    AU.conns.set(r.id, 0);
  }
  if (!byPort.size) return;
  const r = await sh("ss -Htn state established", 8000);
  if (r.code !== 0) return;
  for (const line of r.stdout.split("\n")) {
    const f = line.trim().split(/\s+/);
    const peer = f[4] ?? "";
    const i = peer.lastIndexOf(":");
    if (i < 0 || peer.slice(0, i) !== "127.0.0.1") continue;
    const id = byPort.get(Number(peer.slice(i + 1)));
    if (id) AU.conns.set(id, (AU.conns.get(id) ?? 0) + 1);
  }
}

/**
 * خروجی مناسب برای least ping / least load از روی پینگ واقعی و تعداد اتصال زنده.
 * null یعنی پنل تصمیمی ندارد و هسته به استراتژی/فالبک خودش برمی‌گردد.
 */
function autoTarget(b: Balancer, by: Map<string, ExitRow>, cur: string | null): string | null {
  if (b.strategy !== "leastPing" && b.strategy !== "leastLoad") return null;
  const cands = b.members.filter((id) => by.get(id)?.enabled && !isDown(id));
  if (!cands.length) return null;

  const ms = (id: string) => getHealth(id)?.latencyMs ?? 1e9;
  const load = (id: string) => getConnCount(id);

  if (b.strategy === "leastPing") {
    const measured = cands.filter((id) => {
      const h = getHealth(id);
      return !!h?.ok && h.latencyMs != null;
    });
    if (!measured.length) return null;
    const best = measured.reduce((x, y) => (ms(y) < ms(x) ? y : x));
    if (cur && measured.includes(cur) && ms(cur) <= ms(best) + PING_STICKY_MS) return cur;
    return best;
  }

  const sorted = [...cands].sort((x, y) => load(x) - load(y) || ms(x) - ms(y));
  const best = sorted[0];
  if (cur && cands.includes(cur) && load(cur) === load(best)) return cur;
  return best;
}

/** اعمال انتخاب خودکار روی هسته؛ فقط وقتی تغییر لازم باشد و Override دستی وجود نداشته باشد. */
async function applyAuto(list: Balancer[], rows: ExitRow[]) {
  const by = new Map(rows.map((r) => [r.id, r]));
  for (const b of list) {
    if (OVS.map.has(b.id)) continue;
    const cur = AU.target.get(b.id) ?? null;
    const want = autoTarget(b, by, cur);
    if (want === cur) continue;
    const err = await coreOverride(b.id, want);
    if (err) continue;
    if (want) AU.target.set(b.id, want);
    else AU.target.delete(b.id);
    OVS.since = Date.now();
  }
}

function summarize(list: Balancer[], rows: ExitRow[]): string {
  const by = new Map(rows.map((r) => [r.id, r]));
  const lines = list.map((b) => {
    const head = `${b.name} (${STRATEGY_LABEL[b.strategy]}): `;
    const ov = OVS.map.get(b.id);
    const au = AU.target.get(b.id);
    const mode =
      ov && by.get(ov)?.enabled
        ? `حالت دستی روی ${by.get(ov)?.name ?? ov}`
        : au
          ? `انتخاب خودکار: ${by.get(au)?.name ?? au}`
          : "حالت خودکار (هسته)";
    const parts = b.members
      .filter((id) => by.get(id)?.enabled)
      .map((id) => `${by.get(id)?.name ?? id} ${getHealth(id)?.down ? "قطع" : "سالم"} (${getConnCount(id)} اتصال)`);
    if (!parts.length) return head + "عضو فعالی ندارد.";
    const fb = b.fallback ? ` · فالبک: ${by.get(b.fallback)?.name ?? b.fallback}` : "";
    return head + mode + "؛ " + parts.join("، ") + fb;
  });
  return lines.join("\n") || "بالانسری ساخته نشده است.";
}

/**
 * تست Real delay اعضای فعال، شمارش اتصال، و انتخاب خودکار برای least ping / least load.
 * سوئیچ داخل هسته با xray api bo انجام می‌شود و نیازی به ری‌استارت نیست.
 */
export async function exitTick() {
  if (S.running || !isLive()) return;
  S.running = true;
  try {
    const cfg = await getConfig();
    if (cfg.role !== "kharej") return;

    const rows = await listExits();
    const live = rows.filter((r) => r.enabled);
    const results: { r: ExitRow; p: Awaited<ReturnType<typeof realDelay>> }[] = [];
    let next = 0;
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i >= live.length) return;
        const r = live[i];
        results.push({ r, p: await realDelay(r.socksPort) });
      }
    };
    await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, live.length) }, worker));

    for (const { r, p } of results) {
      const prev = getHealth(r.id);
      const fails = p.ok ? 0 : (prev?.fails ?? 0) + 1;
      const oks = p.ok ? (prev?.oks ?? 0) + 1 : 0;
      let down = prev?.down ?? false;
      if (!down && fails >= FAIL_TO_DOWN) down = true;
      else if (down && oks >= OK_TO_UP) down = false;
      setHealth(r.id, { ok: p.ok, down, latencyMs: p.ms, fails, oks, code: p.code, checkedAt: Date.now() });
      if (!prev?.down && down) void addEvent("warn", "exit", `خروجی «${r.name}» قطع شد`);
      if (prev?.down && !down) void addEvent("ok", "exit", `خروجی «${r.name}» برگشت`);
    }
    for (const [id] of healthEntries()) if (!live.some((r) => r.id === id)) dropHealth(id);

    await countConns(rows);
    const list = normalizeBalancers((await loadBal()).list, rows);
    pruneOverrides(list, rows);
    pruneAuto(list, rows);
    await syncOverrides();
    await applyAuto(list, rows);
    S.note = summarize(list, rows);
  } catch {
    /* next tick */
  } finally {
    S.running = false;
  }
}

/** شروع تایمر مانیتور (یک بار در هر پروسه). */
export function ensureExitMon() {
  if (S.timer) return;
  S.timer = setInterval(() => void exitTick(), INTERVAL);
  setTimeout(() => void exitTick(), 5000);
}
