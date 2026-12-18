"use server";

import { assertAdmin } from "@/lib/auth";
import type { Msg } from "@/lib/apply";
import { listPending, type Pending } from "@/lib/alerts";
import { resolveSuggestion } from "@/lib/tgbot";
import { getSetting, recentEvents, setSetting } from "@/lib/store";
import { getNotif } from "@/lib/notif";
import type { NotifKey } from "@/lib/notif-types";

export interface AlertEv {
  id: number;
  level: string;
  scope: string;
  message: string;
  at: string;
}
export interface AlertsData {
  pending: Pending[];
  events: AlertEv[];
  maxId: number;
}
type Res<T = undefined> = { ok: boolean; error?: string; data?: T; msgs?: Msg[] };

const SEEN_KEY = "alertSeen";

/**
 * فقط رویدادهای پس‌زمینه (مانیتورها) به‌صورت نوتیف نمایش داده می‌شوند تا نوتیف کارهای
 * خود کاربر که همان‌جا با notify نشان داده شده‌اند در صفحه‌های دیگر تکرار نشود.
 */
const BG_SCOPES = new Set(["monitor", "proto", "cdn", "scheduler", "tg", "bot", "update", "quota"]);
function toastable(scope: string, message: string): boolean {
  if (BG_SCOPES.has(scope)) return true;
  // فقط قطع/برگشت خودکار خروجی‌ها پس‌زمینه است؛ روشن/خاموش/حذف/ساخت کار خود کاربر است.
  if (scope === "exit" && /(قطع شد|برگشت)/.test(message)) return true;
  return false;
}

/**
 * رویدادهای جدیدتر از sinceId + پیشنهادهای منتظر تأیید.
 * «آخرین رویداد دیده‌شده» برای هر ادمین در settings ذخیره می‌شود تا حتی با ریمونت‌شدن صفحه
 * یا اجرای چند پروسه، رویداد قدیمی دوباره برنگردد.
 * فقط رویدادهای قابل‌نوتیف (پس‌زمینه) برگردانده می‌شوند؛ maxId همیشه کل رویدادها را جلو می‌برد.
 */
export async function getAlertsAction(sinceId: number): Promise<Res<AlertsData>> {
  const a = await assertAdmin();
  const [pendingRaw, ev, prefs] = await Promise.all([listPending(), recentEvents(30), getNotif()]);
  const pending = pendingRaw.filter((p) => prefs.panel[p.kind === "proto" ? "suggestProto" : "suggestCdn"]);

  const rows = [...ev].sort((x, y) => x.id - y.id);
  const maxId = rows.length ? rows[rows.length - 1].id : 0;

  const map = await getSetting<Record<string, number>>(SEEN_KEY, {});
  const admin = a as { id?: string | number; username?: string };
  const key = String(admin.id ?? admin.username ?? "admin");
  const persisted = Number(map[key]) || 0;

  const since = Math.max(Number(sinceId) || 0, persisted);
  const events = rows
    .filter((e) => e.id > since && toastable(e.scope, e.message) && prefs.panel[e.level as NotifKey] !== false)
    .map((e) => ({ id: e.id, level: e.level, scope: e.scope, message: e.message, at: e.createdAt.toISOString() }));

  const next = Math.max(maxId, persisted);
  if (next > persisted) {
    map[key] = next;
    await setSetting(SEEN_KEY, map);
  }

  return {
    ok: true,
    data: {
      pending: pending.map(({ tg: _tg, ...rest }) => rest),
      events,
      maxId,
    },
  };
}

export async function approveAlertAction(id: string): Promise<Res> {
  await assertAdmin();
  const r = await resolveSuggestion(String(id), "approve", "panel");
  return { ok: r.ok, error: r.error, msgs: r.msgs };
}

export async function rejectAlertAction(id: string): Promise<Res> {
  await assertAdmin();
  const r = await resolveSuggestion(String(id), "reject", "panel");
  return { ok: r.ok, error: r.error };
}
