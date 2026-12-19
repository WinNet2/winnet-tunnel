import { getSetting, setSetting } from "./store";
import { DEF_TIMEZONE, zoneParts } from "./maintenance-types";
import { isQuietHour, normalizeNotif, normalizeNotifPolicy, type NotifKey, type NotifPolicy, type NotifPrefs } from "./notif-types";

const PREFS_KEY = "notif";
const SENT_KEY = "notifSent";
const POLICY_KEY = "notifPolicy";

/** حداقل فاصله بین دو اعلان یکسان (پنل و تلگرام) */
export const SUGGEST_COOLDOWN_MS = 30 * 60_000;

export async function getNotif(): Promise<NotifPrefs> {
  return normalizeNotif(await getSetting<unknown>(PREFS_KEY, {}));
}

export async function saveNotif(v: unknown): Promise<NotifPrefs> {
  const n = normalizeNotif(v);
  await setSetting(PREFS_KEY, n);
  return n;
}

export async function getNotifPolicy(): Promise<NotifPolicy> {
  return normalizeNotifPolicy(await getSetting<unknown>(POLICY_KEY, {}));
}

export async function saveNotifPolicy(v: unknown): Promise<NotifPolicy> {
  const p = normalizeNotifPolicy(v);
  await setSetting(POLICY_KEY, p);
  return p;
}

/** آیا الان در بازه‌ی سکوت تلگرام هستیم؟ منطقه‌ی زمانی همان تنظیم منطقه‌ی زمانی پنل است. */
export async function isTelegramQuiet(now = new Date()): Promise<boolean> {
  const p = await getNotifPolicy();
  if (!p.quietEnabled) return false;
  try {
    const tz = (await getSetting<{ tz?: string }>("timezone", {})).tz || DEF_TIMEZONE.tz;
    return isQuietHour(zoneParts(now, tz).hour, p);
  } catch {
    return false;
  }
}

/** آیا این نوع نوتیفیکیشن در پنل فعال است؟ */
export async function panelEnabled(key: NotifKey): Promise<boolean> {
  return (await getNotif()).panel[key];
}

/** آیا پیشنهادهای تأیید/رد باید به ربات تلگرام (با دکمه تأیید و رد) بروند؟ */
export async function telegramSuggestEnabled(): Promise<boolean> {
  return (await getNotif()).telegram.suggest;
}

/**
 * جلوگیری از اعلان تکراری. اگر برای همین کلید در بازه‌ی cooldown قبلاً اعلان داده شده باشد false
 * برمی‌گرداند. در غیر این صورت زمان را ثبت می‌کند و true برمی‌گرداند.
 * کلید باید شامل مقصد پیشنهاد باشد، مثل "proto:xhttp"؛ پس پیشنهاد جدید با مقصد دیگر بلافاصله اعلان می‌شود.
 */
export async function claimNotify(key: string, cooldownMs = SUGGEST_COOLDOWN_MS): Promise<boolean> {
  const now = Date.now();
  const all = await getSetting<Record<string, number>>(SENT_KEY, {});
  const last = all[key] ?? 0;
  if (last + cooldownMs > now) return false;
  const kept = Object.fromEntries(Object.entries(all).filter(([, t]) => now - t < 24 * 3600_000));
  kept[key] = now;
  await setSetting(SENT_KEY, kept);
  return true;
}

/** پاک‌کردن ثبت اعلان یک کلید (مثلاً بعد از تأیید یا رد، تا پیشنهاد بعدی بدون تأخیر برسد). */
export async function releaseNotify(key: string) {
  const all = await getSetting<Record<string, number>>(SENT_KEY, {});
  if (key in all) {
    delete all[key];
    await setSetting(SENT_KEY, all);
  }
}
