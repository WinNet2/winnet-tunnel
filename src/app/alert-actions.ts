"use server";

import { assertAdmin } from "@/lib/auth";
import type { Msg } from "@/lib/apply";
import { listPending, type Pending } from "@/lib/alerts";
import { resolveSuggestion } from "@/lib/tgbot";
import { recentEvents } from "@/lib/store";
import { getNotif } from "@/lib/notif";
import { notifCategory, type NotifKey } from "@/lib/notif-types";

export interface AlertEv {
  id: number;
  level: string;
  scope: string;
  message: string;
  at: string;
  /** دسته‌ی اعلان برای گروه‌بندی پنل و کنترل تنظیمات */
  category: NotifKey;
  /** Background event that should also pop as a toast (not every event). */
  toast: boolean;
}
export interface AlertsData {
  pending: Pending[];
  events: AlertEv[];
  /** Recent notification feed for the header bell, newest first. */
  recent: AlertEv[];
  maxId: number;
}
type Res<T = undefined> = { ok: boolean; error?: string; data?: T; msgs?: Msg[] };

/**
 * فقط رویدادهای پس‌زمینه (مانیتورها) به‌صورت نوتیف نمایش داده می‌شوند تا نوتیف کارهای
 * خود کاربر که همان‌جا با notify نشان داده شده‌اند در صفحه‌های دیگر تکرار نشود.
 */
const BG_SCOPES = new Set(["monitor", "proto", "cdn", "cleanip", "scheduler", "tg", "bot", "update", "quota"]);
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
  await assertAdmin();
  const [pendingRaw, ev, prefs] = await Promise.all([listPending(), recentEvents(60), getNotif()]);
  const pending = prefs.panel.suggest ? pendingRaw : [];

  const rows = [...ev].sort((x, y) => x.id - y.id);
  const maxId = rows.length ? rows[rows.length - 1].id : 0;
  // Read state lives in the browser (localStorage) so multiple tabs/pages do
  // not swallow each other's notifications. Every page reads the same feed.
  const since = Math.max(0, Number(sinceId) || 0);
  const recent: AlertEv[] = rows
    .map((e) => {
      const category = notifCategory(e.level, e.scope, e.message);
      return {
        id: e.id,
        level: e.level,
        scope: e.scope,
        message: e.message,
        at: e.createdAt.toISOString(),
        category,
        toast: toastable(e.scope, e.message),
      };
    })
    .filter((e) => prefs.panel[e.category])
    .reverse();
  const events = recent.filter((e) => e.id > since && e.toast).reverse();

  return {
    ok: true,
    data: {
      pending: pending.map(({ tg: _tg, ...rest }) => rest),
      events,
      recent,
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
