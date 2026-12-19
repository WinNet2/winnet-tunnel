import { eq } from "drizzle-orm";
import { db } from "@/db";
import { nodes as nodesTable } from "@/db/schema";
import { addEvent, deleteSetting, getSetting, listNodes, setSetting, trafficTotals } from "./store";
import {
  crossedQuotaLevels,
  formatQuotaBytes,
  makeQuotaView,
  normalizeQuotaView,
  quotaLevel,
  type QuotaLevel,
  type QuotaView,
} from "./quota-view";

export { formatQuotaBytes, quotaLevel, quotaPercent } from "./quota-view";
export type { QuotaLevel, QuotaView } from "./quota-view";

const QUOTA_STATE_KEY = "quotaState";
const AUTO_DISABLED_KEY = "quotaAutoDisabled";
const APPLY_PENDING_KEY = "quotaApplyPending";
const bridgeQuotaKey = (id: string) => `bquota:${id}`;

/** خواندن نرخ مصرف همه‌ی لوکیشن‌ها/برخی از آن‌ها برای نمایش و ارسال به بریج. */
export async function getNodeQuotaViews(ids?: string[]): Promise<Record<string, QuotaView>> {
  const [nodes, tr] = await Promise.all([listNodes(), trafficTotals()]);
  const wanted = ids ? new Set(ids) : null;
  const out: Record<string, QuotaView> = {};
  for (const n of nodes) {
    if (wanted && !wanted.has(n.id)) continue;
    const t = tr[n.id] ?? { up: 0, down: 0 };
    const used = (Number(t.up) || 0) + (Number(t.down) || 0);
    out[n.id] = makeQuotaView(n.name, used, Number(n.trafficLimitGb) || 0);
  }
  return out;
}

export async function getNodeQuotaView(id: string): Promise<QuotaView | null> {
  return (await getNodeQuotaViews([id]))[id] ?? null;
}

/** حداقل/حداکثر سطح هشدار ترافیک یک لوکیشن (برای جلوگیری از شکستن مقدار قدیمی). */
function storedLevel(v: unknown): QuotaLevel {
  const n = Math.floor(Number(v) || 0);
  return n >= 2 ? 2 : n >= 1 ? 1 : 0;
}

export async function resetQuotaState(id: string): Promise<void> {
  const st = await getSetting<Record<string, number>>(QUOTA_STATE_KEY, {});
  if (id in st) {
    const next = { ...st };
    delete next[id];
    await setSetting(QUOTA_STATE_KEY, next);
  }
}

/** ثبت اعلان‌های عبور از مرزهای ۸۰٪ و ۱۰۰٪ برای یک لوکیشن (هم روی پورتال و هم روی بریج). */
export async function emitQuotaNotice(name: string, usedBytes: number, limitGb: number, from: number, to: number): Promise<void> {
  const crossed = crossedQuotaLevels(from, to);
  if (!crossed.length) return;
  const human = `${formatQuotaBytes(usedBytes)} / ${limitGb} GB`;
  for (const lvl of crossed) {
    if (lvl === 1) {
      await addEvent("warn", "quota", `لوکیشن «${name}» به ۸۰٪ سقف ترافیک رسید (${human}).`);
    } else {
      await addEvent("warn", "quota", `سقف ترافیک لوکیشن «${name}» پر شد (${human}). برای ادامه، سقف را افزایش دهید یا شمارنده را صفر کنید.`);
    }
  }
}

/** وضعیت ترافیک ذخیره‌شده‌ی یک بریج (از پاسخ desired پورتال). */
export async function getBridgeQuota(bridgeId: string): Promise<QuotaView | null> {
  return normalizeQuotaView(await getSetting<unknown>(bridgeQuotaKey(bridgeId), null));
}

export async function setBridgeQuota(bridgeId: string, quota: QuotaView | null): Promise<void> {
  if (!quota) {
    await deleteSetting(bridgeQuotaKey(bridgeId));
    return;
  }
  await setSetting(bridgeQuotaKey(bridgeId), quota);
}

export async function clearBridgeQuota(bridgeId: string): Promise<void> {
  await deleteSetting(bridgeQuotaKey(bridgeId));
}

const QG = globalThis as typeof globalThis & { __winnetQuotaRun?: Promise<void> };

/**
 * بررسی سقف ترافیک لوکیشن‌ها: هشدار ۸۰٪ و ۱۰۰٪، خاموش‌کردن خودکار لوکیشن پر شده و
 * وصل‌کردن دوباره پس از ریست/افزایش سقف. تغییر واقعی لوکیشن‌ها در پورتال (ایران) اجرا می‌شود.
 */
export async function checkQuotas(): Promise<void> {
  const prev = QG.__winnetQuotaRun ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => checkQuotasInner());
  QG.__winnetQuotaRun = next;
  await next;
}

async function checkQuotasInner(): Promise<void> {
  try {
    const [nodes, tr, stored, autoStored, pendingStored] = await Promise.all([
      listNodes(),
      trafficTotals(),
      getSetting<Record<string, number>>(QUOTA_STATE_KEY, {}),
      getSetting<Record<string, boolean>>(AUTO_DISABLED_KEY, {}),
      getSetting<boolean>(APPLY_PENDING_KEY, false),
    ]);
    const st: Record<string, number> = { ...(stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {}) };
    const autoDisabled: Record<string, boolean> = {};
    if (autoStored && typeof autoStored === "object" && !Array.isArray(autoStored)) {
      for (const [id, v] of Object.entries(autoStored)) if (v === true) autoDisabled[id] = true;
    }
    const ids = new Set(nodes.map((n) => n.id));
    let stateChanged = false;
    let autoChanged = false;
    let nodeChanged = false;
    for (const id of Object.keys(st)) {
      if (!ids.has(id)) {
        delete st[id];
        stateChanged = true;
      }
    }
    for (const id of Object.keys(autoDisabled)) {
      if (!ids.has(id)) {
        delete autoDisabled[id];
        autoChanged = true;
      }
    }
    for (const n of nodes) {
      const limitGb = Number(n.trafficLimitGb) || 0;
      const t = tr[n.id] ?? { up: 0, down: 0 };
      const used = (Number(t.up) || 0) + (Number(t.down) || 0);
      const lvl: QuotaLevel = limitGb > 0 ? quotaLevel(used, limitGb) : 0;
      const prev: QuotaLevel = limitGb > 0 ? storedLevel(st[n.id]) : 0;
      if (lvl > prev) await emitQuotaNotice(n.name, used, limitGb, prev, lvl);
      if (limitGb > 0) {
        if (storedLevel(st[n.id]) !== lvl || !(n.id in st)) {
          st[n.id] = lvl;
          stateChanged = true;
        }
      } else if (n.id in st) {
        delete st[n.id];
        stateChanged = true;
      }
      if (lvl === 2) {
        if (n.enabled) {
          // سقف پر شده: اتصال این لوکیشن باید قطع و خود لوکیشن خاموش شود.
          await db.update(nodesTable).set({ enabled: false }).where(eq(nodesTable.id, n.id));
          n.enabled = false;
          autoDisabled[n.id] = true;
          autoChanged = true;
          nodeChanged = true;
        }
      } else if (autoDisabled[n.id]) {
        delete autoDisabled[n.id];
        autoChanged = true;
        if (!n.enabled) {
          await db.update(nodesTable).set({ enabled: true }).where(eq(nodesTable.id, n.id));
          n.enabled = true;
          nodeChanged = true;
          await addEvent("ok", "quota", `محدودیت ترافیک لوکیشن «${n.name}» برداشته شد و لوکیشن دوباره فعال شد.`);
        }
      }
    }
    if (stateChanged) await setSetting(QUOTA_STATE_KEY, st);
    if (autoChanged) await setSetting(AUTO_DISABLED_KEY, autoDisabled);
    let pending = pendingStored === true;
    if (nodeChanged && !pending) {
      pending = true;
      await setSetting(APPLY_PENDING_KEY, true);
    }
    if (pending) {
      const { applyConfig } = await import("./apply");
      const r = await applyConfig().catch(() => ({ ok: false, msgs: [] }));
      if (r.ok) await setSetting(APPLY_PENDING_KEY, false);
    }
  } catch {
    /* بررسی بعدی */
  }
}
