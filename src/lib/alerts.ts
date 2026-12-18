import { randomUUID } from "node:crypto";
import { getSetting, setSetting } from "./store";
import type { TgRef } from "./telegram";

export const PENDING_KINDS = ["proto", "cdn"] as const;
export type PendingKind = (typeof PENDING_KINDS)[number];

export interface Pending {
  id: string;
  kind: PendingKind;
  /** فرمت: «<bridgeId>:<مقدار>» */
  target: string;
  title: string;
  body: string;
  at: number;
  /** شناسه‌ی پیام تلگرام (به کلاینت فرستاده نمی‌شود). */
  tg?: TgRef;
}

const PKEY = "pending";
const RKEY = "rejected";
const REJECT_MS = 6 * 3600_000;
/** Lifetime of a pending suggestion (the panel card auto-hides after 2 minutes too). */
export const PENDING_TTL_MS = 120_000;
const MAX = 40;

const valid = (x: Pending | null | undefined): x is Pending =>
  !!x && (PENDING_KINDS as readonly string[]).includes(x.kind);
const bridgeOf = (target: string) => target.split(":")[0];

export async function listPending(): Promise<Pending[]> {
  const all = await getSetting<Pending[]>(PKEY, []);
  const now = Date.now();
  return all.filter(valid).filter((p) => now - p.at <= PENDING_TTL_MS);
}

/** Remove expired proposals, forget their buttons in Telegram and apply a short snooze. */
export async function expirePending(): Promise<number> {
  const all = await getSetting<Pending[]>(PKEY, []);
  const now = Date.now();
  const expired = all.filter((p) => valid(p) && now - p.at > PENDING_TTL_MS);
  if (!expired.length) return 0;
  await setSetting(PKEY, all.filter((p) => !expired.includes(p)));
  const rej = await getSetting<Record<string, number>>(RKEY, {});
  for (const p of expired) rej[`${p.kind}:${p.target}`] = now + 15 * 60_000;
  await setSetting(RKEY, rej);
  try {
    const tg = await import("./telegram");
    for (const p of expired) if (p.tg) await tg.deleteSuggestionMessage(p.tg).catch(() => {});
  } catch {
    /* ignore telegram failures */
  }
  return expired.length;
}

async function save(list: Pending[]) {
  await setSetting(PKEY, list.filter(valid).slice(-MAX));
}

export async function getPending(id: string): Promise<Pending | null> {
  return (await listPending()).find((x) => x.id === id) ?? null;
}

/**
 * ثبت پیشنهاد. برای هر (نوع، بریج) فقط یک پیشنهاد است؛ پیشنهاد بریج‌های دیگر دست نمی‌خورد.
 */
export async function addPending(p: {
  kind: PendingKind;
  target: string;
  title: string;
  body: string;
}): Promise<{ pending: Pending | null; replaced: Pending[] }> {
  const key = `${p.kind}:${p.target}`;
  const rej = await getSetting<Record<string, number>>(RKEY, {});
  if ((rej[key] ?? 0) > Date.now()) return { pending: null, replaced: [] };

  const list = await listPending();
  if (list.some((x) => x.kind === p.kind && x.target === p.target)) return { pending: null, replaced: [] };

  const bid = bridgeOf(p.target);
  const replaced = list.filter((x) => x.kind === p.kind && bridgeOf(x.target) === bid);
  const pending: Pending = { ...p, id: randomUUID().slice(0, 8), at: Date.now() };
  await save([...list.filter((x) => !replaced.includes(x)), pending]);
  return { pending, replaced };
}

export async function setPendingTg(id: string, tg: TgRef): Promise<void> {
  const list = await listPending();
  if (!list.some((x) => x.id === id)) return;
  await save(list.map((x) => (x.id === id ? { ...x, tg } : x)));
}

/** حذف همه‌ی پیشنهادهای یک نوع (و در صورت داشتن شناسه، فقط همان بریج). */
export async function removePending(kind: PendingKind, bid?: string): Promise<Pending[]> {
  const all = await listPending();
  const removed = all.filter((x) => x.kind === kind && (!bid || bridgeOf(x.target) === bid));
  if (removed.length) await save(all.filter((x) => !removed.includes(x)));
  return removed;
}

export async function removePendingById(id: string): Promise<Pending | null> {
  const list = await listPending();
  const p = list.find((x) => x.id === id) ?? null;
  if (p) await save(list.filter((x) => x.id !== id));
  return p;
}

export async function rejectPending(id: string): Promise<Pending | null> {
  const list = await listPending();
  const p = list.find((x) => x.id === id) ?? null;
  if (p) {
    const rej = await getSetting<Record<string, number>>(RKEY, {});
    const now = Date.now();
    const cleaned = Object.fromEntries(Object.entries(rej).filter(([, until]) => until > now));
    cleaned[`${p.kind}:${p.target}`] = now + REJECT_MS;
    await setSetting(RKEY, cleaned);
    await save(list.filter((x) => x.id !== id));
  }
  return p;
}
