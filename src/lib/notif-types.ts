// فقط تایپ و ثابت. در کامپوننت‌های کلاینت هم استفاده می‌شود، پس وابستگی سرور ندارد.

export const NOTIF_KEYS = ["suggestProto", "suggestCdn", "ok", "warn", "error", "info"] as const;
export type NotifKey = (typeof NOTIF_KEYS)[number];

export const NOTIF_LABEL: Record<NotifKey, string> = {
  suggestProto: "پیشنهاد سوئیچ پروتکل",
  suggestCdn: "پیشنهاد سوئیچ CDN",
  ok: "رویدادهای موفق",
  warn: "هشدارها",
  error: "خطاها",
  info: "رویدادهای اطلاعاتی",
};

export const NOTIF_HINT: Record<NotifKey, string> = {
  suggestProto: "کارت تأیید/رد وقتی پروتکل بهتری پیدا شود",
  suggestCdn: "کارت تأیید/رد وقتی CDN بهتری پیدا شود",
  ok: "مثل اعمال موفق تنظیمات یا برگشت اتصال",
  warn: "مثل قطع شدن CDN یا پروتکل",
  error: "مثل خطای اعمال کانفیگ",
  info: "پیام‌های عادی سیستم",
};

export interface NotifPrefs {
  /** نمایش در پنل (Toast و کارت پیشنهاد) */
  panel: Record<NotifKey, boolean>;
  /** ارسال پیشنهادهای سوئیچ به تلگرام (با دکمه تأیید و رد) */
  telegram: { suggestProto: boolean; suggestCdn: boolean };
}

export const DEF_NOTIF: NotifPrefs = {
  panel: { suggestProto: true, suggestCdn: true, ok: true, warn: true, error: true, info: true },
  telegram: { suggestProto: true, suggestCdn: true },
};

export function normalizeNotif(raw: unknown): NotifPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<NotifPrefs>;
  const panel = { ...DEF_NOTIF.panel };
  for (const k of NOTIF_KEYS) if (typeof r.panel?.[k] === "boolean") panel[k] = r.panel[k];
  const telegram = { ...DEF_NOTIF.telegram };
  if (typeof r.telegram?.suggestProto === "boolean") telegram.suggestProto = r.telegram.suggestProto;
  if (typeof r.telegram?.suggestCdn === "boolean") telegram.suggestCdn = r.telegram.suggestCdn;
  return { panel, telegram };
}
