// فقط تایپ و ثابت. در کامپوننت‌های کلاینت هم استفاده می‌شود، پس وابستگی سرور ندارد.

/** دسته‌های واقعی اعلان؛ مبنای تنظیمات پنل/تلگرام و گروه‌بندی زنگ اعلان‌ها. */
export const NOTIF_KEYS = ["suggest", "connectivity", "cleanip", "system", "info"] as const;
export type NotifKey = (typeof NOTIF_KEYS)[number];

/** رویدادهای اطلاعاتی فقط در پنل هستند؛ گزینه‌ی تلگرام ندارند. */
export const NOTIF_TG_KEYS = ["suggest", "connectivity", "cleanip", "system"] as const;
export type NotifTgKey = (typeof NOTIF_TG_KEYS)[number];

export const NOTIF_LABEL: Record<NotifKey, string> = {
  suggest: "پیشنهاد سوئیچ پروتکل و CDN",
  connectivity: "قطع و برگشت اتصال CDN و پروتکل",
  cleanip: "سوئیچ آی‌پی تمیز",
  system: "خطاهای سیستمی و پنل",
  info: "رویدادهای اطلاعاتی",
};

export const NOTIF_HINT: Record<NotifKey, string> = {
  suggest: "پیشنهادهای منتظر تأیید برای تغییر پروتکل یا CDN",
  connectivity: "قطع‌شدن، برگشت و سوئیچ خودکار CDN، پروتکل، تانل و خروجی‌ها",
  cleanip: "سوئیچ خودکار و خطاهای مانیتور آی‌پی تمیز",
  system: "خطاها و هشدارهای اعمال کانفیگ، بکاپ، به‌روزرسانی، ترافیک و سرویس",
  info: "گزارش کارهای عادی و رویدادهای اطلاعاتی؛ فقط در پنل",
};

export interface NotifPrefs {
  /** نمایش در پنل (زنگ اعلان‌ها و کارت پیشنهاد) */
  panel: Record<NotifKey, boolean>;
  /** ارسال دسته‌های عملیاتی به تلگرام؛ رویدادهای اطلاعاتی تلگرام ندارند. */
  telegram: Record<NotifTgKey, boolean>;
}

export const DEF_NOTIF: NotifPrefs = {
  panel: { suggest: true, connectivity: true, cleanip: true, system: true, info: true },
  telegram: { suggest: true, connectivity: true, cleanip: true, system: true },
};

/** سکوت شبانه‌ی تلگرام: در این بازه فقط اعلان‌های غیرحیاتی جمع می‌شوند. */
export interface NotifPolicy {
  quietEnabled: boolean;
  /** ساعت محلی شروع (0 تا 23)، شامل خود ساعت. */
  quietStart: number;
  /** ساعت محلی پایان (0 تا 23)، بدون شامل خود ساعت. */
  quietEnd: number;
}

export const DEF_NOTIF_POLICY: NotifPolicy = { quietEnabled: false, quietStart: 23, quietEnd: 7 };

function notifHour(v: unknown, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(23, Math.round(n))) : fallback;
}

export function normalizeNotifPolicy(raw: unknown): NotifPolicy {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    quietEnabled: r.quietEnabled === true,
    quietStart: notifHour(r.quietStart, DEF_NOTIF_POLICY.quietStart),
    quietEnd: notifHour(r.quietEnd, DEF_NOTIF_POLICY.quietEnd),
  };
}

/** آیا ساعت محلی داخل بازه‌ی سکوت است؟ شروع=پایان یعنی سکوت غیرفعال. */
export function isQuietHour(hour: number, policy: NotifPolicy): boolean {
  if (!policy.quietEnabled || policy.quietStart === policy.quietEnd) return false;
  const h = Math.floor((((Number.isFinite(hour) ? hour : 0) % 24) + 24) % 24);
  return policy.quietStart < policy.quietEnd
    ? h >= policy.quietStart && h < policy.quietEnd
    : h >= policy.quietStart || h < policy.quietEnd;
}

/** قطع/برگشت اتصال و خطاهای error در سکوت شبانه هم فوراً می‌روند. */
export function notifBypassesQuiet(category: NotifKey, level: string): boolean {
  return category === "connectivity" || level === "error";
}

/** متن نمونه‌ی «تست این دسته»؛ برای تست واقعی مسیر پنل و تلگرام. */
export const NOTIF_SAMPLE: Record<NotifKey, string> = {
  suggest: "پیام آزمایشی — پیشنهاد سوئیچ پروتکل و CDN. این پیشنهاد فقط نمونه است.",
  connectivity: "پیام آزمایشی — قطع و برگشت اتصال CDN و پروتکل. این رخداد فقط نمونه است.",
  cleanip: "پیام آزمایشی — سوئیچ آی‌پی تمیز و خطای مانیتور. این رخداد فقط نمونه است.",
  system: "پیام آزمایشی — خطا یا هشدار سیستمی و پنل. این رخداد فقط نمونه است.",
  info: "پیام آزمایشی — رویداد اطلاعاتی؛ این دسته فقط در پنل نمایش داده می‌شود.",
};

export function normalizeNotif(raw: unknown): NotifPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as { panel?: Record<string, unknown>; telegram?: Record<string, unknown> };
  const panel = { ...DEF_NOTIF.panel };
  for (const k of NOTIF_KEYS) {
    const v = r.panel?.[k];
    if (typeof v === "boolean") panel[k] = v;
  }
  // نسخه‌های قبلی: پیشنهاد پروتکل/CDN یکی بود؛ اگر هر دو خاموش باشند همان خاموشی حفظ می‌شود.
  if (typeof r.panel?.suggest !== "boolean") {
    const oldSuggest = [r.panel?.suggestProto, r.panel?.suggestCdn].filter((v): v is boolean => typeof v === "boolean");
    if (oldSuggest.length) panel.suggest = oldSuggest.some(Boolean);
  }
  // «خطاها»ی قبلی معادل نزدیک‌ترین دسته‌ی جدید (خطاهای سیستمی و پنل) است.
  if (typeof r.panel?.system !== "boolean" && typeof r.panel?.error === "boolean") panel.system = r.panel.error;

  const telegram = { ...DEF_NOTIF.telegram };
  for (const k of NOTIF_TG_KEYS) {
    const v = r.telegram?.[k];
    if (typeof v === "boolean") telegram[k] = v;
  }
  if (typeof r.telegram?.suggest !== "boolean") {
    const oldSuggest = [r.telegram?.suggestProto, r.telegram?.suggestCdn].filter((v): v is boolean => typeof v === "boolean");
    if (oldSuggest.length) telegram.suggest = oldSuggest.some(Boolean);
  }
  if (typeof r.telegram?.system !== "boolean" && typeof r.telegram?.error === "boolean") telegram.system = r.telegram.error;
  return { panel, telegram };
}

/**
 * یک رویداد ذخیره‌شده را به یکی از دسته‌های اعلان نگاشت می‌کند.
 * قطع/برگشت و سوئیچ‌های CDN و پروتکل از پیام‌های موفق/هشدار عمومی جدا هستند؛
 * پیام‌های تأیید موفقیت و لاگ‌های عادی در دسته‌ی اطلاعاتی (فقط پنل) می‌مانند.
 */
export function notifCategory(level: string, scope: string, message: string): NotifKey {
  if (scope === "cleanip") {
    if (message.includes("سوئیچ شد") || message.startsWith("مانیتور آی‌پی تمیز ناموفق")) return "cleanip";
    return "info";
  }
  if (scope === "cdn" || scope === "proto") {
    if (message.startsWith("تنظیمات هوشمند")) return "info";
    if (message.includes("پیشنهاد")) return "suggest";
    return "connectivity";
  }
  if (scope === "monitor" && (level === "warn" || level === "ok")) return "connectivity";
  if (scope === "exit" && (message.includes("قطع شد") || message.includes("برگشت"))) return "connectivity";
  if (level === "error" || level === "warn") return "system";
  return "info";
}
