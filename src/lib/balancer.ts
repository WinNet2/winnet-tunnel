import { getSetting, setSetting } from "./store";
import type { ExitRow } from "./proxies";
import { DEFAULT_OUT_TAG, STRATEGIES, exitOutTag, type Strategy } from "./routing";

export const BAL_PROBE_URL = "https://www.gstatic.com/generate_204";
export const BAL_PROBE_INTERVAL = "15s";

/**
 * انتخاب‌گر ثابت observatory: پیشوند outboundهای خروجی.
 * Xray در subjectSelector پیشوند را match می‌کند؛ به این ترتیب با ساخت/حذف بالانسر یا خروجی،
 * این بخش از کانفیگ هرگز تغییر نمی‌کند و اعمال زنده نیازی به ری‌استارت هسته ندارد.
 */
export const OBS_SUBJECT_PREFIX = ["exit"];

/** فالبک «مستقیم»: همان اوتباند پیش‌فرض همین سرور. */
export const DIRECT_FALLBACK = DEFAULT_OUT_TAG;

/** تگ اوتباند بالانسر در Xray؛ همان تگی که قوانین Routing به آن اشاره می‌کنند. */
export const balTag = (id: string) => exitOutTag(`bal-${id}`);

export interface Balancer {
  id: string;
  name: string;
  strategy: Strategy;
  /** شناسه‌ی خروجی‌ها (Psiphon/Tor)؛ بدون محدودیت تعداد */
  members: string[];
  /** خروجی فالبک؛ «exit» یعنی مستقیم، شناسه‌ی خروجی یعنی همان خروجی، null یعنی فالبک ندارد. */
  fallback: string | null;
}

export interface Health {
  ok: boolean | null;
  down: boolean;
  latencyMs: number | null;
  fails: number;
  oks: number;
  code: number;
  checkedAt: number;
}

export interface BalStore {
  list: Balancer[];
}

export interface XrayBalancer {
  tag: string;
  selector: string[];
  fallbackTag?: string;
  strategy: { type: Strategy };
}

interface HStore {
  health: Map<string, Health>;
}
const g = globalThis as typeof globalThis & { __winnetBalHealth?: HStore };
const HS: HStore = (g.__winnetBalHealth ??= { health: new Map() });

export const getHealth = (id: string): Health | undefined => HS.health.get(id);
export const setHealth = (id: string, h: Health) => {
  HS.health.set(id, h);
};
export const dropHealth = (id: string) => {
  HS.health.delete(id);
};
export const healthEntries = (): [string, Health][] => [...HS.health.entries()];
export const isDown = (id: string) => !!HS.health.get(id)?.down;

/** فقط اعضا و فالبکِ معتبر؛ فالبک نمی‌تواند عضو همان بالانسر باشد. فالبک «مستقیم» همیشه معتبر است. */
export function normalizeBalancers(raw: unknown, rows: ExitRow[]): Balancer[] {
  if (!Array.isArray(raw)) return [];
  const known = new Set(rows.map((r) => r.id));
  const seen = new Set<string>();
  const out: Balancer[] = [];
  for (const x of raw.slice(0, 200)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Partial<Balancer>;
    if (typeof o.id !== "string" || !/^[A-Za-z0-9]{4,32}$/.test(o.id) || seen.has(o.id)) continue;
    seen.add(o.id);
    const members = [...new Set(Array.isArray(o.members) ? o.members : [])].filter(
      (m): m is string => typeof m === "string" && known.has(m),
    );
    const strategy = (STRATEGIES as readonly string[]).includes(String(o.strategy))
      ? (o.strategy as Strategy)
      : "roundRobin";
    const fallback =
      typeof o.fallback === "string" &&
      (o.fallback === DIRECT_FALLBACK || known.has(o.fallback)) &&
      !members.includes(o.fallback)
        ? o.fallback
        : null;
    out.push({
      id: o.id,
      name: String(o.name ?? "").trim().slice(0, 40) || `بالانسر ${out.length + 1}`,
      strategy,
      members,
      fallback,
    });
  }
  return out;
}

export async function loadBal(): Promise<BalStore> {
  const s = await getSetting<Partial<BalStore>>("balancers", {});
  return { list: Array.isArray(s.list) ? s.list : [] };
}

export async function saveBal(v: BalStore) {
  await setSetting("balancers", v);
}

/** تگ فالبک Xray برای یک بالانسر؛ null یعنی فالبک ندارد یا معتبر نیست. */
function fallbackTagOf(b: Balancer, on: Set<string>): string | null {
  if (!b.fallback) return null;
  if (b.fallback === DIRECT_FALLBACK) return DEFAULT_OUT_TAG;
  return on.has(b.fallback) && !b.members.includes(b.fallback) ? exitOutTag(b.fallback) : null;
}

/**
 * بالانسرهای آماده‌ی Xray.
 * فقط اعضای فعال وارد Selector می‌شوند. بالانسری که هیچ عضو فعالی ندارد ساخته نمی‌شود.
 */
export function xrayBalancers(list: Balancer[], rows: ExitRow[]): XrayBalancer[] {
  const on = new Set(rows.filter((r) => r.enabled).map((r) => r.id));
  const out: XrayBalancer[] = [];
  for (const b of list) {
    const selector = b.members.filter((m) => on.has(m)).map((m) => exitOutTag(m));
    if (!selector.length) continue;
    const fb = fallbackTagOf(b, on);
    out.push({
      tag: balTag(b.id),
      selector,
      strategy: { type: b.strategy },
      ...(fb ? { fallbackTag: fb } : {}),
    });
  }
  return out;
}

/**
 * بخش‌های observatory برای Least load و Least ping.
 *
 * ساختار این بخش ثابت است و به تعداد/اعضای بالانسرها و خروجی‌ها وابسته نیست؛
 * چون API برای تغییر observatory وجود ندارد و هر تغییری ری‌استارت هسته را لازم دارد.
 * subjectSelector پیشوند ثابت «exit» است که همه‌ی outboundهای خروجی (exit-<id>) و خروجی
 * فعال/مستقیم را پوشش می‌دهد. Balancerها همچنان فقط اعضای فعالِ selector خودشان را می‌بینند.
 */
export function xrayObservatory(_bals: XrayBalancer[], _list: Balancer[]): Record<string, unknown> {
  return {
    observatory: {
      subjectSelector: [...OBS_SUBJECT_PREFIX],
      probeUrl: BAL_PROBE_URL,
      probeInterval: BAL_PROBE_INTERVAL,
      enableConcurrency: true,
    },
    burstObservatory: {
      subjectSelector: [...OBS_SUBJECT_PREFIX],
      pingConfig: {
        destination: BAL_PROBE_URL,
        interval: BAL_PROBE_INTERVAL,
        sampling: 3,
        timeout: "5s",
      },
    },
  };
}
