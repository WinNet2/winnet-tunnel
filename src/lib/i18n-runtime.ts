// Runtime English translations for Persian strings generated on the server
// (activity events, monitor notes, evaluation summaries, action results).
// Loaded on the client for display-time localization: no Node/server imports.
import { currentUiLang, t } from "./i18n";

type Rule = [RegExp, (m: RegExpExecArray) => string];

/** Convert Persian/Arabic digits and letter variants to a canonical form for matching. */
function normalizeFa(text: string): string {
  return text
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/ي/g, "ی")
    .replace(/ى/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u00a0/g, " ");
}

function num(s: string): number {
  return Number(normalizeFa(s));
}

function plural(n: number, one: string, many?: string): string {
  return n === 1 ? one : many ?? one + "s";
}

function listEn(s: string): string {
  return s.replace(/\s*،\s*/g, ", ");
}

function isList(s: string): boolean {
  return /،/.test(s);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Translate the "current protocol latency" sub-phrase embedded in protocol notes. */
function enCurTxt(s: string): string {
  const t = normalizeFa(s);
  if (t === "نامشخص") return "unknown";
  if (t === "قطع") return "down";
  const m = /^([0-9]+) ms \(میانه‌ی 3 نمونه\)$/.exec(t);
  if (m) return m[1] + " ms (median of 3 samples)";
  return s;
}

function enProtoLabel(s: string): string {
  return s === "پروتکل فعلی" ? "current protocol" : s;
}

function enBy(s: string): string {
  return s === "پنل" ? "panel" : s === "تلگرام" ? "Telegram" : s;
}

function enBackupNote(note: string): string {
  const t = normalizeFa(note);
  if (!t) return "";
  if (t === " و به تلگرام ارسال شد") return " and sent to Telegram";
  if (t === " (بزرگ‌تر از 50 مگابایت؛ فقط روی سرور ذخیره شد)") {
    return " (larger than 50 MB; saved on the server only)";
  }
  const m = /^ \(ارسال به تلگرام ناموفق: ([\s\S]+)\)$/.exec(t);
  if (m) return " (sending to Telegram failed: " + m[1] + ")";
  return note;
}

const CHALLENGE_HINT_FA =
  "به تست‌ها چالش امنیتی (cf-mitigated) می‌دهد؛ وضعیت واقعی قابل تشخیص نیست و سوئیچی انجام نمی‌شود. در پنل Cloudflare گزینه‌ی Bot Fight Mode را خاموش کنید یا برای دامنه قانون Skip بسازید (راهنما بالای همین بخش).";

const CHALLENGE_HINT_EN =
  "Tests are receiving a security challenge (cf-mitigated); the real status cannot be determined and no switch will be made. Turn off Bot Fight Mode in the Cloudflare dashboard or create a Skip rule for the domain (see the guide at the top of this section).";

const AUTO_SWITCH_PREFIX = "به‌صورت خودکار سوئیچ شد. ";
const UPDATE_TEXT_EN: Record<string, string> = {
  "دریافت سورس جدید از گیت‌هاب": "Download new source from GitHub",
  "جایگزینی فایل‌های پنل": "Replace panel files",
  "نصب وابستگی‌ها": "Install dependencies",
  "بیلد پنل": "Build panel",
  "ری‌استارت پنل و بازگشت": "Restart panel and return",
  "دریافت اطلاعات آخرین ریلیز Xray": "Fetch latest Xray release info",
  "دانلود هسته‌ی Xray": "Download Xray core",
  "بررسی SHA-256 فایل": "Verify file SHA-256",
  "استخراج باینری": "Extract binary",
  "تست کانفیگ با باینری جدید": "Test config with new binary",
  "جایگزینی باینری و ری‌استارت Xray": "Replace binary and restart Xray",
  "فایل‌ها جایگزین شد": "Files replaced",
  "وابستگی‌ها نصب شد": "Dependencies installed",
  "بیلد با موفقیت انجام شد": "Build completed successfully",
  "در انتظار ری‌استارت پنل...": "Waiting for panel restart...",
  "نیازی به آپدیت نبود": "No update needed",
  "دیجست از GitHub دریافت نشد": "No digest received from GitHub",
  "SHA-256 دانلود مطابقت ندارد": "Downloaded SHA-256 does not match",
  "SHA-256 معتبر": "SHA-256 verified",
  "باینری استخراج شد": "Binary extracted",
  "تست کانفیگ موفق بود": "Config test passed",
  "پنل با نسخه‌ی جدید بالا آمد": "Panel started on the new version",
  "آرشیو سورس معتبر نیست.": "Invalid source archive.",
  "فرایند به‌روزرسانی نیمه‌کاره ماند.": "The update process was left unfinished.",
  "باینری xray در آرشیو پیدا نشد": "The xray binary was not found in the archive",
  "اجرای باینری جدید ناموفق بود": "Failed to run the new binary",
  "Xray بعد از آپدیت بالا نیامد؛ نسخه‌ی قبلی بازگردانی شد": "Xray did not start after the update; the previous version was restored",
  "به‌روزرسانی فقط روی سرور واقعی (Linux + systemd + Xray) فعال است.": "Updates are only available on a real server (Linux + systemd + Xray).",
  "یک به‌روزرسانی دیگر در حال اجراست.": "Another update is already in progress.",
  "یک به‌روزرسانی در حال اجراست؛ صبر کنید تا تمام شود.": "An update is already in progress; wait for it to finish.",
  "نسخه‌ی پنل در GitHub پیدا نشد": "Panel version was not found on GitHub",
  "ریلیز Xray پیدا نشد": "Xray release was not found",
  "خروجی خطایی ثبت نشد": "No error output was recorded",
  "دریافت سورس": "Fetching source",
  "پشتیبان‌گیری سورس": "Back up source",
  "پشتیبان‌گیری بیلد": "Back up build",
  "جایگزینی فایل‌ها": "Replace files",
  "دانلود Xray": "Download Xray",
  "استخراج zip": "Extract zip",
  "نصب unzip": "Install unzip",
  "جایگزینی باینری": "Replace binary",
};


const RULES: Rule[] = [
  // Approval results that include the evaluation sentence.
  [/^پروتکل با تأیید ([\s\S]+) به (.+) تغییر کرد — ([\s\S]+)$/, (m) => "Protocol was changed to " + m[2] + " with approval by " + enBy(m[1]) + " — " + (translate(m[3]) ?? m[3])],
  [/^با تأیید ([\s\S]+) فقط از (.+) استفاده می‌شود — ([\s\S]+)$/, (m) => "With approval by " + enBy(m[1]) + ", only " + m[2] + " will be used — " + (translate(m[3]) ?? m[3])],
  [/^([\s\S]+) \(تأیید شد ولی اعمال ناموفق بود\.\)$/, (m) => (translate(m[1]) ?? m[1]) + " (approved, but applying failed.)"],
  // ───── account / auth ─────
  [/^ورود دو مرحله‌ای برای مدیر «(.+)» فعال شد$/, (m) => "Two-factor authentication was enabled for admin «" + m[1] + "»"],
  [/^ورود دو مرحله‌ای برای مدیر «(.+)» غیرفعال شد$/, (m) => "Two-factor authentication was disabled for admin «" + m[1] + "»"],
  [/^یک نشست \(دستگاه\) دیگر بسته شد$/, () => "One other session (device) was closed"],
  [/^([0-9]+) نشست دیگر بسته شد$/, (m) => { const n = num(m[1]); return m[1] + " other " + plural(n, "session") + (n === 1 ? " was" : " were") + " closed"; }],
  [/^مدیر جدید «(.+)» ساخته شد$/, (m) => "New admin «" + m[1] + "» was created"],
  [/^مدیر «(.+)» حذف شد$/, (m) => "Admin «" + m[1] + "» was deleted"],
  [/^حساب مدیر «(.+)» ساخته شد$/, (m) => "Admin account «" + m[1] + "» was created"],
  [/^رمز عبور تغییر کرد$/, () => "Password changed"],

  // ───── tunnel / nodes / service ─────
  [/^تانل CDN حذف شد؛ پروتکل‌ها و CDNها خاموش، دامنه‌ها پاک و Xray متوقف شد$/, () => "CDN tunnel deleted; protocols and CDNs disabled, domains cleared, and Xray stopped"],
  [/^نقش سرور روی «(.+)» تنظیم شد$/, (m) => {
    const role = m[1] === "ایران (مستر)" ? "Iran (master)" : m[1] === "خارج (بریج)" ? "Foreign (bridge)" : m[1];
    return "Server role was set to «" + role + "»";
  }],
  [/^لوکیشن «(.+)» ساخته شد \(SOCKS (.+)\)$/, (m) => "Location «" + m[1] + "» was created (SOCKS " + m[2] + ")"],
  [/^لوکیشن «(.+)» (فعال|غیرفعال) شد$/, (m) => "Location «" + m[1] + "» was " + (m[2] === "فعال" ? "enabled" : "disabled")],
  [/^لوکیشن «(.+)» حذف شد$/, (m) => "Location «" + m[1] + "» was deleted"],
  [/^UUID لوکیشن «(.+)» چرخانده شد؛ Bundle و کانفیگ قبلی دیگر کار نمی‌کنند$/, (m) => "UUID for location «" + m[1] + "» was rotated; the previous Bundle and config no longer work"],
  [/^شمارنده ترافیک لوکیشن «(.+)» صفر شد$/, (m) => "Traffic counter for location «" + m[1] + "» was reset to zero"],
  [/^Xray متوقف شد$/, () => "Xray was stopped"],

  // ───── bridge actions / bridge notes ─────
  [/^بریج «(.+)» اضافه شد$/, (m) => "Bridge «" + m[1] + "» was added"],
  [/^بریج «(.+)» حذف شد$/, (m) => "Bridge «" + m[1] + "» was deleted"],
  [/^تنظیمات CDN بریج «(.+)» ذخیره شد$/, (m) => "CDN settings for bridge «" + m[1] + "» were saved"],
  [/^پروتکل (.+) بریج «(.+)» (روشن|خاموش) شد$/, (m) => "Protocol " + m[1] + " for bridge «" + m[2] + "» was " + (m[3] === "روشن" ? "enabled" : "disabled")],
  [/^تنظیمات CDN و پروتکل از پورتال دریافت و اعمال شد$/, () => "CDN and protocol settings were received from the portal and applied"],
  [/^تنظیمات CDN و پروتکل با پورتال یکسان است$/, () => "CDN and protocol settings match the portal"],
  [/^آی‌پی تمیز (.+) برای (Cloudflare|ArvanCloud) · (VLESS · (?:WebSocket|HTTPUpgrade|XHTTP) · TLS) بریج «(.+)» انتخاب شد$/, (m) => "Clean IP " + m[1] + " was selected for " + m[2] + " · " + m[3] + " of bridge «" + m[4] + "»"],
  [/^آی‌پی تمیز (Cloudflare|ArvanCloud) · (VLESS · (?:WebSocket|HTTPUpgrade|XHTTP) · TLS) بریج «(.+)» برداشته شد$/, (m) => "Clean IP for " + m[1] + " · " + m[2] + " of bridge «" + m[3] + "» was removed"],
  [/^سوئیچ خودکار آی‌پی تمیز (Cloudflare|ArvanCloud) · (VLESS · (?:WebSocket|HTTPUpgrade|XHTTP) · TLS) (روشن|خاموش) شد$/, (m) => "Clean IP auto-switch for " + m[1] + " · " + m[2] + " was " + (m[3] === "روشن" ? "enabled" : "disabled")],
  [/^بررسی مجدد آی‌پی‌های تمیز بریج انجام شد: ([0-9]+) سالم از ([0-9]+) تست$/, (m) => "Bridge clean IP recheck completed: " + m[1] + " healthy out of " + m[2] + " tested"],
  [/^(.+) به‌صورت دستی انتخاب شد؛ سوئیچ خودکار CDN خاموش شد\.$/, (m) => m[1] + " was selected manually; CDN auto-switch was turned off."],
  [/^سوئیچ خودکار CDN دوباره فعال شد\.$/, () => "CDN auto-switch was re-enabled."],
  [/^(VLESS · (?:WebSocket|HTTPUpgrade|XHTTP) · TLS) روشن شد\.$/, (m) => m[1] + " was enabled."],
  [/^(VLESS · (?:WebSocket|HTTPUpgrade|XHTTP) · TLS) خاموش شد\.$/, (m) => m[1] + " was disabled."],
  [/^تنظیمات جدید از پورتال دریافت و اعمال شد\.$/, () => "New settings were received from the portal and applied."],
  [/^تنظیمات با پورتال یکسان است\.$/, () => "Settings match the portal."],
  [/^اپدیت خودکار (روشن|خاموش) شد\.(?: (دریافت الان ناموفق بود؛ در گزارش بعدی دوباره تلاش می‌شود\.|تنظیمات جدید از پورتال اعمال شد\.))?$/, (m) => {
    let out = "Auto-update was " + (m[1] === "روشن" ? "enabled." : "disabled.");
    if (m[2]) out += " " + (m[2].startsWith("دریافت") ? "The fetch failed now; it will be retried on the next report." : "New settings were applied from the portal.");
    return out;
  }],
  [/^آی‌پی تمیز (.+) اعمال شد\.$/, (m) => "Clean IP " + m[1] + " was applied."],
  [/^به آدرس\/دامنه‌ی پیش‌فرض برگشت\.$/, () => "Reverted to the default address/domain."],
  [/^سوئیچ خودکار روشن شد\.$/, () => "Auto-switch was enabled."],
  [/^سوئیچ خودکار خاموش شد\.$/, () => "Auto-switch was disabled."],
  [/^بررسی مجدد انجام شد: ([0-9]+) سالم، ([0-9]+) حذف از ([0-9]+) آی‌پی\.$/, (m) => "Recheck completed: " + m[1] + " healthy, " + m[2] + " removed out of " + m[3] + " IPs."],
  [/^آی‌پی تمیزی برای بررسی وجود ندارد\.$/, () => "There is no clean IP to check."],

  // ───── bulk actions ─────
  [/^([0-9]+) خروجی (حذف شد|فعال شد|غیرفعال شد)$/, (m) => {
    const n = num(m[1]);
    const label = m[2] === "حذف شد" ? "deleted" : m[2] === "فعال شد" ? "enabled" : "disabled";
    return m[1] + " " + plural(n, "exit") + " " + label;
  }],
  [/^([0-9]+) لوکیشن (فعال|غیرفعال) شد$/, (m) => {
    const n = num(m[1]);
    return m[1] + " " + plural(n, "location") + (n === 1 ? " was " : " were ") + (m[2] === "فعال" ? "enabled" : "disabled");
  }],
  [/^([0-9]+) لوکیشن حذف شد$/, (m) => {
    const n = num(m[1]);
    return m[1] + " " + plural(n, "location") + (n === 1 ? " was " : " were ") + "deleted";
  }],

  // ───── maintenance / settings ─────
  [/^تنظیمات نوع اعلان‌ها ذخیره شد$/, () => "Notification type settings saved"],
  [/^منطقه‌ی زمانی زمان‌بندی روی «(.+)» تنظیم شد$/, (m) => "Scheduling time zone was set to «" + m[1] + "»"],
  [/^بات تلگرام فعال شد$/, () => "Telegram bot was enabled"],
  [/^بات تلگرام غیرفعال شد$/, () => "Telegram bot was disabled"],
  [/^بکاپ (hourly|daily|weekly) فعال شد$/, (m) => capitalize(m[1]) + " backup was enabled"],
  [/^بکاپ خودکار غیرفعال شد$/, () => "Automatic backup was disabled"],
  [/^بکاپ ناموفق: ([\s\S]+)$/, (m) => "Backup failed: " + m[1]],
  [/^پاک‌سازی لاگ (hourly|daily|weekly) فعال شد؛ نگه‌داری ([0-9]+) روز$/, (m) => capitalize(m[1]) + " log cleanup was enabled; retention " + m[2] + " days"],
  [/^پاک‌سازی خودکار لاگ غیرفعال شد$/, () => "Automatic log cleanup was disabled"],
  [/^پاک‌سازی ناموفق: ([\s\S]+)$/, (m) => "Cleanup failed: " + m[1]],

  // ───── SSL / panel ─────
  [/^پورت پنل روی (.+) تنظیم شد$/, (m) => "Panel port was set to " + m[1]],
  [/^پچ ورود به پنل تغییر کرد$/, () => "Panel login path was changed"],
  [/^پچ تصادفی جدید برای پنل ساخته شد$/, () => "A new random panel login path was generated"],
  [/^صدور گواهی ناموفق بود$/, () => "Certificate issuance failed"],
  [/^گواهی معتبر پنل صادر شد$/, () => "A valid panel certificate was issued"],

  // ───── apply ─────
  [/^اعمال تنظیمات رد شد: ([\s\S]+)$/, (m) => "Applying settings was rejected: " + m[1]],
  [/^تانل CDN غیرفعال شد \(هیچ پروتکلی روشن نیست\)$/, () => "CDN tunnel disabled (no protocols are enabled)"],
  [/^اعمال در حالت پیش‌نمایش \(بدون Xray\)$/, () => "Applied in preview mode (without Xray)"],
  [/^کانفیگ نامعتبر: ([\s\S]+)$/, (m) => "Invalid config: " + m[1]],
  [/^تداخل پورت: ([\s\S]+)$/, (m) => "Port conflict: " + m[1]],
  [/^اعمال زنده ناموفق بود: ([\s\S]+)$/, (m) => "Live apply failed: " + m[1]],
  [/^ری‌استارت Xray ناموفق بود$/, () => "Xray restart failed"],

  // ───── backup ─────
  [/^بکاپ دیتابیس ساخته شد \((.+), ([0-9.]+) MB\)([\s\S]*)$/, (m) => "Database backup created (" + m[1] + ", " + m[2] + " MB)" + enBackupNote(m[3])],
  [/^دیتابیس از بکاپ «(.+)» بازگردانی شد \(بکاپ ایمنی: (.+)\)\.$/, (m) => "Database restored from backup «" + m[1] + "» (safety backup: " + m[2] + ")."],
  [/^بازگردانی بکاپ ناموفق بود: ([\s\S]+)$/, (m) => "Backup restore failed: " + m[1]],

  // ───── clean IP monitor ─────
  [/^مانیتور آی‌پی تمیز ناموفق بود: ([\s\S]+)$/, (m) => "Clean IP monitor failed: " + m[1]],
  [/^آی‌پی تمیز ([^ ]+) بریج «(.+)» به (.+) سوئیچ شد \(([0-9]+) ms\)$/, (m) => "Clean IP " + m[1] + " for bridge «" + m[2] + "» was switched to " + m[3] + " (" + m[4] + " ms)"],
  [/^آی‌پی تمیز ([^ ]+) بریج «(.+)» به ([^ ]+) سوئیچ شد؛ ([\s\S]+)$/, (m) => "Clean IP " + m[1] + " for bridge «" + m[2] + "» was switched to " + m[3] + "; " + (translate(m[4]) ?? m[4])],
  [/^تغییر لازم است؛ تا ([0-9]+) دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل IP\.$/, (m) => "A change is needed; it will wait " + m[1] + " minutes after the last switch unless the IP is completely down."],
  [/^انتخاب دستی آی‌پی تمیز$/, () => "Manual clean IP selection"],
  [/^برداشتن آی‌پی تمیز$/, () => "Clean IP removed"],
  [/^ارزیابی: (.+) قطع بود؛ (.+) با میانه‌ی 3 نمونه ([0-9]+) ms در ([0-9]+) راند تأیید شد\.$/, (m) => "Evaluation: " + m[1] + " was down; " + m[2] + " was confirmed with a median of 3 samples of " + m[3] + " ms in " + m[4] + " rounds."],
  [/^ارزیابی: (.+) با میانه‌ی 3 نمونه ([0-9]+) ms در ([0-9]+) راند پیاپی از (.+) \(([0-9]+) ms\) بهتر بود\.$/, (m) => "Evaluation: " + m[1] + " with a median of 3 samples of " + m[2] + " ms was better than " + m[4] + " (" + m[5] + " ms) for " + m[3] + " consecutive rounds."],
  [/^سوئیچ خودکار به (.+) \(([0-9]+) ms\) — ([\s\S]+)$/, (m) => "Auto-switched to " + m[1] + " (" + m[2] + " ms) — " + (translate(m[3]) ?? m[3])],
  [/^(\S+) \(میانه‌ی 3 نمونه: ([0-9]+) ms\) از (\S+) \((.+?)\) بهتر است؛ تأیید ([0-9]+) از ([0-9]+) راند\.$/, (m) => m[1] + " (median of 3 samples: " + m[2] + " ms) is better than " + m[3] + " (" + enCurTxt(m[4]) + "); confirmation " + m[5] + " of " + m[6] + " rounds."],
  [/^(\S+) \(میانه‌ی 3 نمونه: ([0-9]+) ms\) به‌اندازه‌ی کافی از (\S+) \((.+?) ms\) سریع‌تر نیست \(حداقل ([0-9]+)[٪%] و ([0-9]+) ms\)\.$/, (m) => m[1] + " (median of 3 samples: " + m[2] + " ms) is not sufficiently faster than " + m[3] + " (" + m[4] + " ms) (at least " + m[5] + "% and " + m[6] + " ms)."],
  [/^پروتکل\/دامنه غیرفعال$/, () => "Protocol/domain disabled"],
  [/^قطع$/, () => "Down"],
  [/^تأخیر بالا \(([0-9]+) ms\)$/, (m) => "High latency (" + m[1] + " ms)"],
  [/^آی‌پی جایگزینی موجود نیست$/, () => "No replacement IP available"],
  [/^همه‌ی کاندیدهای موجود موقتاً در لیست سیاه هستند$/, () => "All available candidates are temporarily blacklisted"],
  [/^تنظیمات سوئیچ خودکار آی‌پی تمیز بریج «(.+)» ذخیره شد$/, (m) => "Clean-IP auto-switch settings for bridge «" + m[1] + "» were saved"],
  [/^قفل انتخاب دستی آی‌پی تمیز (.+) بریج «(.+)» (روشن|خاموش) شد$/, (m) => "Manual clean-IP lock for " + m[1] + " of bridge «" + m[2] + "» was " + (m[3] === "روشن" ? "enabled" : "disabled")],
  [/^اعمال سوئیچ ناموفق بود، به IP قبلی برگشت$/, () => "Applying the switch failed; reverted to the previous IP"],
  [/^سوئیچ خودکار به ([^ ]+) \(([0-9]+) ms\)$/, (m) => "Auto-switched to " + m[1] + " (" + m[2] + " ms)"],
  [/^هیچ جایگزین سالمی پیدا نشد$/, () => "No healthy replacement was found"],
  [/^نامشخص$/, () => "Unknown"],
  [/^پروتکل فعلی$/, () => "Current protocol"],
  [/^([0-9]+) ms \(میانه‌ی 3 نمونه\)$/, (m) => m[1] + " ms (median of 3 samples)"],
  [/^جدید$/, () => "new"],

  // ───── balancer / exit monitor ─────
  [/^انتخاب‌های بالانسرها با ری‌استارت هسته پاک شد$/, () => "Balancer selections were cleared after the core restart"],
  [/^Override بالانسر «(.+)» روی خروجی دستی تنظیم شد$/, (m) => "Balancer «" + m[1] + "» override was set to a manual exit"],
  [/^Override بالانسر «(.+)» لغو شد$/, (m) => "Balancer «" + m[1] + "» override was cleared"],
  [/^خروجی «(.+)» قطع شد$/, (m) => "Exit «" + m[1] + "» went down"],
  [/^خروجی «(.+)» برگشت$/, (m) => "Exit «" + m[1] + "» recovered"],

  // ───── tunnel monitor ─────
  [/^تانل «(.+)» دوباره برقرار شد \((.+)\)$/, (m) => "Tunnel «" + m[1] + "» was restored (" + m[2] + ")"],
  [/^تانل «(.+)» قطع شد: ([\s\S]+)$/, (m) => "Tunnel «" + m[1] + "» went down: " + (translate(m[2]) ?? m[2])],
  [/^آی‌پی خروجی دریافت نشد$/, () => "Could not get the exit IP"],

  // ───── CDN monitor ─────
  [/^بر اساس آخرین ارزیابی، (?:(.+?) قطع بود و )?(.+?)(?: با ([0-9]+(?:\.[0-9]+)?) ms)? بهترین گزینه‌ی سالم است؛ تانل CDN به «(.+)» سوئیچ شد$/, (m) => {
    const downs = m[1] ? listEn(m[1]) : "";
    const n = m[1] ? m[1].split("،").length : 0;
    let out = "Based on the latest evaluation, ";
    if (downs) out += downs + (n === 1 ? " was" : " were") + " down and ";
    out += m[2] + (m[3] ? " (" + m[3] + " ms)" : "") + " is the best healthy option; the CDN tunnel was switched to «" + m[4] + "»";
    return out;
  }],
  [/^بر اساس آخرین ارزیابی هیچ CDN سالمی وجود نداشت؛ همه‌ی مسیرهای CDN دوباره فعال شدند$/, () => "Based on the latest evaluation, no healthy CDN was available; all CDN routes were re-enabled"],
  [/^هیچ CDN سالمی وجود ندارد\.$/, () => "No healthy CDN is available."],
  [/^هیچ CDN سالمی نیست؛ همه‌ی مسیرها فعال نگه داشته شده‌اند\.$/, () => "No healthy CDN is available; all routes have been kept active."],
  [/^هیچ CDN سالمی نیست؛ همه مسیرها دوباره فعال شدند$/, () => "No healthy CDN is available; all routes were re-enabled."],
  [/^همه‌ی CDNهای فعال \((.+)\) سالم‌اند؛ سوئیچ خودکار خاموش است و چیزی تغییر نمی‌کند(?: \((.+?) کنار گذاشته شده است\))?\.$/, (m) => "All active CDNs (" + listEn(m[1]) + ") are healthy; auto-switch is off and nothing will change" + (m[2] ? " (excluded: " + listEn(m[2]) + ")" : "") + "."],
  [/^(.+) قطع است؛ منتظر تأیید شما برای استفاده از (.+)\.$/, (m) => listEn(m[1]) + (isList(m[1]) ? " are" : " is") + " down; waiting for your approval to use " + m[2] + "."],
  [/^(.+) طبق اولویت فعال است(?:؛ (.+) کنار گذاشته شد)?\.$/, (m) => m[1] + " is active according to priority" + (m[2] ? "; " + listEn(m[2]) + (isList(m[2]) ? " were" : " was") + " excluded" : "") + "."],
  [/^تغییر لازم است؛ تا ([0-9]+) دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل CDN\.$/, (m) => "A change is needed; it will wait " + m[1] + " minutes after the last switch unless the CDN is completely down."],
  [/^CDN فعال: (.+?)(?: \((.+?) کنار گذاشته شد\))?$/, (m) => "Active CDN: " + m[1] + (m[2] ? " (" + listEn(m[2]) + " excluded)" : "")],
  [/^(.+) قطع است\. فقط از (.+) استفاده شود؟$/, (m) => listEn(m[1]) + (isList(m[1]) ? " are" : " is") + " down. Use only " + m[2] + "?"],
  [/^پیشنهاد سوئیچ CDN · (.+)$/, (m) => "CDN switch suggestion · " + m[1]],
  [/^پیشنهاد سوئیچ پروتکل · (.+)$/, (m) => "Protocol switch suggestion · " + m[1]],
  [/^CDN «(.+)» قطع شد \(کد ([\s\S]+)\)$/, (m) => "CDN «" + m[1] + "» went down (code " + m[2] + ")"],
  [/^CDN «(.+)» برگشت$/, (m) => "CDN «" + m[1] + "» recovered"],
  [/^چالش امنیتی CDN «(.+)» برطرف شد$/, (m) => "CDN «" + m[1] + "» security challenge was resolved"],
  [/^پروتکل (.+) قطع شد \(کد ([\s\S]+)\)$/, (m) => "Protocol " + m[1] + " went down (code " + m[2] + ")"],
  [/^پروتکل (.+) برگشت$/, (m) => "Protocol " + m[1] + " recovered"],
  [/^پروتکل با تأیید ([\s\S]+) به (.+) تغییر کرد$/, (m) => "Protocol was changed to " + m[2] + " with approval by " + enBy(m[1])],
  [/^با تأیید ([\s\S]+) فقط از (.+) استفاده می‌شود$/, (m) => "With approval by " + enBy(m[1]) + ", only " + m[2] + " will be used"],
  [/^اتصال گزارش به پورتال برقرار شد$/, () => "Report connection to the portal was established"],
  [/^ارسال گزارش به پورتال ناموفق بود \(([\s\S]+)\)$/, (m) => "Sending the report to the portal failed (" + m[1] + ")"],

  // ───── protocol monitor / evaluation notes ─────
  [/^هیچ پروتکل سالمی با 3 نمونه‌ی موفق برای مقایسه وجود ندارد\.$/, () => "No healthy protocol with 3 successful samples is available for comparison."],
  [/^(\S+) \(میانه‌ی 3 نمونه: (.+)\) همین الان بهترین گزینه است\.$/, (m) => m[1] + " (median of 3 samples: " + enCurTxt(m[2]) + ") is currently the best option."],
  [/^(.+?) \((.+)\) نگه داشته شد؛ (.+?) \(([0-9]+) ms\) به‌اندازه‌ی کافی بهتر نیست \(حداقل ([0-9]+)[٪%] و ([0-9]+) ms\)\.$/, (m) => enProtoLabel(m[1]) + " (" + enCurTxt(m[2]) + ") was kept; " + m[3] + " (" + m[4] + " ms) is not sufficiently better (at least " + m[5] + "% and " + m[6] + " ms)."],
  [/^(.+?) \(میانه‌ی 3 نمونه: ([0-9]+) ms\) بهتر از (.+?) \((.+)\) است؛ تأیید ([0-9]+) از ([0-9]+) راند\.$/, (m) => m[1] + " (median of 3 samples: " + m[2] + " ms) is better than " + enProtoLabel(m[3]) + " (" + enCurTxt(m[4]) + "); confirmation " + m[5] + " of " + m[6] + " rounds."],
  [/^(.+?) \(میانه‌ی 3 نمونه: ([0-9]+) ms\) در ([0-9]+) راند پیاپی بهتر از (.+?) \((.+)\) بود؛ منتظر تأیید شما\.$/, (m) => m[1] + " (median of 3 samples: " + m[2] + " ms) was better than " + enProtoLabel(m[4]) + " (" + enCurTxt(m[5]) + ") for " + m[3] + " consecutive rounds; waiting for your approval."],
  [/^(.+?) \(([0-9]+) ms\) در ([0-9]+) راند پیاپی بهتر است؛ تا ([0-9]+) دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل پروتکل\.$/, (m) => m[1] + " (" + m[2] + " ms) has been better for " + m[3] + " consecutive rounds; it will wait " + m[4] + " minutes after the last switch unless the protocol is completely down."],
  [/^پس از ([0-9]+) راند تأییدشده، به‌صورت خودکار از (.+) به (.+?) \(میانه‌ی 3 نمونه: ([0-9]+) ms\) سوئیچ شد\.$/, (m) => "After " + m[1] + " confirmed rounds, automatically switched from " + enProtoLabel(m[2]) + " to " + m[3] + " (median of 3 samples: " + m[4] + " ms)."],
  [/^بر اساس میانه‌ی 3 نمونه در ([0-9]+) راند پیاپی، (.+?) \(([0-9]+) ms\) از (.+?) \((.+)\) بهتر بود؛ پروتکل تانل به (.+) سوئیچ شد$/, (m) => "Based on the median of 3 samples over " + m[1] + " consecutive rounds, " + m[2] + " (" + m[3] + " ms) was better than " + enProtoLabel(m[4]) + " (" + enCurTxt(m[5]) + "); the tunnel protocol was switched to " + m[6]],
  [/^بر اساس آخرین تست، پروتکل (WebSocket|HTTPUpgrade|XHTTP) از (WebSocket|HTTPUpgrade|XHTTP) بهتر بوده و سوئیچ به این پروتکل انجام شد\.$/, (m) => "Based on the latest test, " + m[1] + " was better than " + m[2] + ", and the tunnel was switched to this protocol."],
  [/^بر اساس آخرین تست، پروتکل (WebSocket|HTTPUpgrade|XHTTP) بهترین گزینه بوده و سوئیچ به این پروتکل انجام شد\.$/, (m) => "Based on the latest test, " + m[1] + " was the best option, and the tunnel was switched to this protocol."],
  [/^VLESS · (WebSocket|HTTPUpgrade|XHTTP) · TLS \(میانه‌ی 3 نمونه: ([0-9]+) ms\) از VLESS · (WebSocket|HTTPUpgrade|XHTTP) · TLS \((.+)\) بهتر است\.$/, (m) => "VLESS · " + m[1] + " · TLS (median of 3 samples: " + m[2] + " ms) is better than VLESS · " + m[3] + " · TLS (" + enCurTxt(m[4]) + ")."],

  // ───── outbounds / routing labels ─────
  [/^Direct · خروجی همین سرور$/, () => "Direct · this server"],
  [/^خروجی مستقیم همین سرور$/, () => "Direct outbound from this server"],
  [/^بالانسر · (.+?) \((Random|Round robin|Least ping|Least load)\)$/, (m) => "Balancer · " + m[1] + " (" + m[2] + ")"],
  [/^بالانسر · (.+)$/, (m) => "Balancer · " + m[1]],
  [/^(.+) · با فالبک$/, (m) => m[1] + " · with fallback"],
  // ───── proxies / exits ─────
  [/^کانفیگ Psiphon ذخیره شد$/, () => "Psiphon config saved"],
  [/^خروجی «(.+)» \((Tor|Psiphon)\) روی پورت ([0-9]+) ساخته شد$/, (m) => "Exit «" + m[1] + "» (" + m[2] + ") was created on port " + m[3]],
  [/^خروجی «(.+)» (روشن|خاموش) شد$/, (m) => "Exit «" + m[1] + "» was " + (m[2] === "روشن" ? "enabled" : "disabled")],
  [/^خروجی «(.+)» حذف شد$/, (m) => "Exit «" + m[1] + "» was deleted"],

  // ───── quota ─────
  [/^لوکیشن «(.+)» به 80[٪%] سقف ترافیک رسید \((.+)\)\.$/, (m) => "Location «" + m[1] + "» reached 80% of its traffic limit (" + m[2] + ")."],
  [/^سقف ترافیک لوکیشن «(.+)» پر شد \((.+)\)\. برای ادامه، سقف را افزایش دهید یا شمارنده را صفر کنید\.$/, (m) => "The traffic limit for location «" + m[1] + "» has been reached (" + m[2] + "). To continue, increase the limit or reset the counter."],
  [/^سقف ترافیک این لوکیشن پر شده است؛ برای فعال‌سازی دوباره، سقف را افزایش دهید یا شمارنده را صفر کنید\.$/, () => "This location's traffic limit has been reached; to enable it again, increase the limit or reset the counter."],
  [/^محدودیت ترافیک لوکیشن «(.+)» برداشته شد و لوکیشن دوباره فعال شد\.$/, (m) => "The traffic limit for location «" + m[1] + "» was lifted and the location was re-enabled."],

  // ───── log cleanup scheduler ─────
  [/^پاک‌سازی لاگ: ([0-9]+) رویداد، ([0-9]+) پروب و ([0-9]+) فایل موقت قدیمی‌تر از ([0-9]+) روز حذف شد$/, (m) => "Log cleanup: " + m[1] + " events, " + m[2] + " probes and " + m[3] + " temporary files older than " + m[4] + " days were deleted"],

  // ───── telegram suggestions / approvals ─────
  [/^(.+?)؛ از نوتیفیکیشن‌ها یا تلگرام تأیید یا رد کنید\.$/, (m) => (translate(m[1]) ?? m[1]) + "; approve or reject it from Notifications or Telegram."],
  [/^پیشنهاد «(.+)» از (.+) رد شد \(تا 6 ساعت دوباره نمایش داده نمی‌شود\)$/, (m) => "Suggestion «" + (translate(m[1]) ?? m[1]) + "» was rejected by " + m[2] + " (it will not be shown again for 6 hours)"],

  // ───── updater ─────
  [/^نسخه‌ی جدید پنل موجود است: (.+) \(نصب‌شده: (.+)\)\. از بخش «سرویس و لاگ» به‌روزرسانی کنید\.$/, (m) => "A new panel version is available: " + m[1] + " (installed: " + m[2] + "). Update from the \"Service and logs\" section."],
  [/^نسخه‌ی جدید Xray Core موجود است: (.+) \(نصب‌شده: (.+)\)\. از بخش «سرویس و لاگ» به‌روزرسانی کنید\.$/, (m) => "A new Xray Core version is available: " + m[1] + " (installed: " + (translate(m[2]) ?? m[2]) + "). Update from the \"Service and logs\" section."],
  [/^به‌روزرسانی (پنل|Xray) در مرحله‌ی «(.+)» ناموفق بود: ([\s\S]+)$/, (m) => "Updating " + (m[1] === "پنل" ? "the panel" : "Xray") + " failed at the «" + m[2] + "» stage: " + (translate(m[3]) ?? m[3])],
  [/^به‌روزرسانی (پنل|Xray Core) آغاز شد \((.+?) → (.+)\)$/, (m) => (m[1] === "پنل" ? "Panel" : "Xray Core") + " update started (" + m[2] + " → " + (translate(m[3]) ?? m[3]) + ")"],
  [/^به‌روزرسانی ناموفق بود: ([\s\S]+)$/, (m) => "Update failed: " + (translate(m[1]) ?? m[1])],
  [/^به‌روزرسانی پنل ناموفق بود؛ فایل‌های قبلی بازگردانی شدند\.$/, () => "Panel update failed; previous files were restored."],
  [/^هسته‌ی Xray به نسخه‌ی (.+) به‌روزرسانی شد$/, (m) => "Xray core was updated to version " + m[1]],
  [/^پنل به نسخه‌ی (.+) به‌روزرسانی و ری‌استارت شد$/, (m) => "Panel was updated to version " + m[1] + " and restarted"],

  // Update job step titles, details and errors shown in the update panel.
  [/^(دریافت سورس جدید از گیت‌هاب|جایگزینی فایل‌های پنل|نصب وابستگی‌ها|بیلد پنل|ری‌استارت پنل و بازگشت|دریافت اطلاعات آخرین ریلیز Xray|دانلود هسته‌ی Xray|بررسی SHA-256 فایل|استخراج باینری|تست کانفیگ با باینری جدید|جایگزینی باینری و ری‌استارت Xray|فایل‌ها جایگزین شد|وابستگی‌ها نصب شد|بیلد با موفقیت انجام شد|در انتظار ری‌استارت پنل\.\.\.|نیازی به آپدیت نبود|دیجست از GitHub دریافت نشد|SHA-256 دانلود مطابقت ندارد|SHA-256 معتبر|باینری استخراج شد|تست کانفیگ موفق بود|پنل با نسخه‌ی جدید بالا آمد|آرشیو سورس معتبر نیست\.|فرایند به‌روزرسانی نیمه‌کاره ماند\.|باینری xray در آرشیو پیدا نشد|اجرای باینری جدید ناموفق بود|Xray بعد از آپدیت بالا نیامد؛ نسخه‌ی قبلی بازگردانی شد|به‌روزرسانی فقط روی سرور واقعی \(Linux \+ systemd \+ Xray\) فعال است\.|یک به‌روزرسانی دیگر در حال اجراست\.|یک به‌روزرسانی در حال اجراست؛ صبر کنید تا تمام شود\.|نسخه‌ی پنل در GitHub پیدا نشد|ریلیز Xray پیدا نشد|خروجی خطایی ثبت نشد|دریافت سورس|پشتیبان‌گیری سورس|پشتیبان‌گیری بیلد|جایگزینی فایل‌ها|دانلود Xray|استخراج zip|نصب unzip|جایگزینی باینری)$/, (m) => UPDATE_TEXT_EN[m[1]] ?? m[1]],
  [/^نسخه (.+)$/, (m) => "Version " + m[1]],
  [/^نسخه‌ی (.+) از نصب‌شده \((.+)\) جدیدتر نیست$/, (m) => "Version " + m[1] + " is not newer than installed (" + m[2] + ")"],
  [/^Xray (.+) فعال است$/, (m) => "Xray " + m[1] + " is running"],
  [/^کانفیگ فعلی با باینری جدید تست نشد: ([\s\S]+)$/, (m) => "Current config failed with the new binary: " + m[1]],
  [/^(.+) \(exit (-?[0-9]+)\):\n([\s\S]*)$/, (m) => (translate(m[1]) ?? m[1]) + " (exit " + m[2] + "):\n" + m[3]],
  // ───── WARP over MASQUE ─────
  [/^اکانت WARP over MASQUE ساخته شد \((.+)\)$/, (m) => "WARP over MASQUE account was created (" + listEn(m[1]) + ")"],
  [/^outbound «warp-masque» اضافه و اعمال شد$/, () => "Outbound «warp-masque» was added and applied"],
  [/^outbound «warp-masque» حذف شد$/, () => "Outbound «warp-masque» was deleted"],

  // ───── portal evaluation note ─────
  [/^(.+) به تست‌ها چالش امنیتی \(cf-mitigated\) می‌دهد؛ وضعیت واقعی قابل تشخیص نیست\.$/, (m) => listEn(m[1]) + (isList(m[1]) ? " are" : " is") + " giving tests a security challenge (cf-mitigated); the real status cannot be determined."],
  [/^(.+) قطع است؛ ([0-9]+) CDN سالم باقی مانده است\.$/, (m) => {
    const n = num(m[2]);
    return listEn(m[1]) + (isList(m[1]) ? " are" : " is") + " down; " + m[2] + " healthy CDN" + (n === 1 ? " remains." : "s remain.");
  }],
  // ───── shared clean-IP, smart settings & scanner notes ─────
  [/^آی‌پی فعلی سالم است$/, () => "Current clean IP is healthy"],
  [/^آی‌پی تمیز (.+) بریج «(.+)» دستی اعمال شد$/, (m) => "Clean IP " + m[1] + " for bridge «" + m[2] + "» was applied manually"],
  [/^آی‌پی تمیز دستی بریج «(.+)» پاک شد؛ (.+) از لیست اسکن‌شده انتخاب شد$/, (m) => "Manual clean IP for bridge «" + m[1] + "» was cleared; " + m[2] + " was selected from the scanned list"],
  [/^آی‌پی تمیز دستی بریج «(.+)» پاک شد$/, (m) => "Manual clean IP for bridge «" + m[1] + "» was cleared"],
  [/^این آی‌پی در لیست آی‌پی‌های تمیز (.+) نیست؛ ابتدا از صفحه‌ی اسکنر همان CDN آن را اسکن کنید\.$/, (m) => "This IP is not in the clean-IP list for " + m[1] + "; scan it first from that CDN's scanner page."],
  [/^آی‌پی تمیز (.+) \((Cloudflare|ArvanCloud)\) بریج «(.+)» دستی اعمال شد$/, (m) => "Clean IP " + m[1] + " (" + m[2] + ") for bridge «" + m[3] + "» was applied manually"],
  [/^آی‌پی تمیز دستی (Cloudflare|ArvanCloud) بریج «(.+)» پاک شد؛ (.+) از لیست اسکن‌شده انتخاب شد$/, (m) => "Manual clean IP for " + m[1] + " on bridge «" + m[2] + "» was cleared; " + m[3] + " was selected from its scanned list"],
  [/^آی‌پی تمیز دستی (Cloudflare|ArvanCloud) بریج «(.+)» پاک شد$/, (m) => "Manual clean IP for " + m[1] + " on bridge «" + m[2] + "» was cleared"],
  [/^آی‌پی تمیز (Cloudflare|ArvanCloud) بریج «(.+)» از لیست همان CDN انتخاب شد$/, (m) => "Clean IP for " + m[1] + " on bridge «" + m[2] + "» was selected from that CDN's list"],
  [/^سوئیچ خودکار آی‌پی تمیز بریج «(.+)» (روشن|خاموش) شد$/, (m) => "Clean-IP auto-switch for bridge «" + m[1] + "» was " + (m[2] === "روشن" ? "enabled" : "disabled")],
  [/^انتخاب خودکار از لیست اسکن‌شده$/, () => "Automatic selection from the scanned list"],
  [/^ارزیابی: (.+) با میانه‌ی 3 نمونه ([0-9]+) ms انتخاب شد\.$/, (m) => "Evaluation: " + m[1] + " was selected with a median of 3 samples of " + m[2] + " ms."],
  [/^تنظیمات هوشمند سوئیچ خودکار CDN بریج «(.+)» ذخیره شد$/, (m) => "CDN auto-switch smart settings for bridge «" + m[1] + "» were saved"],
  [/^تنظیمات هوشمند سوئیچ خودکار پروتکل بریج «(.+)» ذخیره شد$/, (m) => "Protocol auto-switch smart settings for bridge «" + m[1] + "» were saved"],
  [/^یک اسکن در حال اجراست؛ کمی بعد دوباره تلاش کنید\.$/, () => "A scan is already running; try again shortly."],
  [/^تعداد نامعتبر است\.$/, () => "Invalid count."],
  [/^هیچ CDN فعالی با دامنه برای اسکن روی این بریج نیست\.$/, () => "No active CDN with a domain is available to scan on this bridge."],
  [/^هیچ پروتکل فعالی برای اسکن روی این بریج نیست\.$/, () => "No active protocol is available to scan on this bridge."],
  [/^این اسکن پیدا نشد یا منقضی شده است\.$/, () => "This scan was not found or has expired."],
  [/^بررسی همین بریج در حال اجراست\.$/, () => "A check for this bridge is already running."],
  [/^این بخش فقط روی سرور خارج \(بریج\) است\.$/, () => "This section is only available on the foreign server (bridge)."],
  [/^همه‌ی CDNهای فعال \((.+)\) سالم‌اند\.$/, (m) => "All active CDNs (" + listEn(m[1]) + ") are healthy."],
  [/^CDN فعالی با دامنه و Address ندارید\.$/, () => "You have no active CDN with a domain and Address."],
];

function applyRules(text: string): string | null {
  for (let i = 0; i < RULES.length; i++) {
    const m = RULES[i][0].exec(text);
    if (m) return RULES[i][1](m);
  }
  return null;
}

/** Translate the body of a "Bridge «name»: ..." server message. */
function translateBridgeMessage(text: string): string | null {
  const m = /^بریج «([\s\S]+?)»: ([\s\S]+)$/.exec(text);
  if (!m) return null;
  const inner = translate(m[2]);
  if (inner === null) return null;
  return "Bridge «" + m[1] + "»: " + inner;
}

/** Notes that end with the shared Cloudflare challenge hint. */
function translateHintSuffix(text: string): string | null {
  if (!text.endsWith(CHALLENGE_HINT_FA)) return null;
  const prefix = text.slice(0, text.length - CHALLENGE_HINT_FA.length).replace(/\s+$/, "");
  if (!prefix) return CHALLENGE_HINT_EN;
  const p = translate(prefix) ?? listEn(prefix);
  return p + ": " + CHALLENGE_HINT_EN;
}

/** "به‌صورت خودکار سوئیچ شد. " + CDN note. */
function translateAutoSwitchNote(text: string): string | null {
  if (!text.startsWith(AUTO_SWITCH_PREFIX)) return null;
  const inner = translate(text.slice(AUTO_SWITCH_PREFIX.length));
  if (inner === null) return null;
  return "Switched automatically. " + inner;
}

/** Exit monitor summarize() output: one line per balancer, joined by newlines. */
function translateExitSummary(text: string): string | null {
  const lines = text.split("\n");
  let changed = false;
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === "بالانسری ساخته نشده است.") {
      out.push("No balancers have been created.");
      changed = true;
      continue;
    }
    const head = /^(.*) \((Random|Round robin|Least ping|Least load)\): (.*)$/.exec(line);
    if (!head) return null;
    const name = head[1];
    const strategy = head[2];
    let body = head[3];
    if (body === "عضو فعالی ندارد.") {
      out.push(name + " (" + strategy + "): has no enabled members.");
      changed = true;
      continue;
    }
    let fallback = "";
    const fbMark = " · فالبک: ";
    const fbIdx = body.lastIndexOf(fbMark);
    if (fbIdx >= 0) {
      fallback = body.slice(fbIdx + fbMark.length);
      body = body.slice(0, fbIdx);
    }
    const sep = body.indexOf("؛ ");
    if (sep < 0) return null;
    const modeFa = body.slice(0, sep);
    const partsFa = body.slice(sep + 2);
    let mode: string;
    if (modeFa === "حالت خودکار (هسته)") mode = "Automatic mode (core)";
    else if (modeFa.startsWith("حالت دستی روی ")) mode = "Manual mode on " + modeFa.slice("حالت دستی روی ".length);
    else if (modeFa.startsWith("انتخاب خودکار: ")) mode = "Auto selection: " + modeFa.slice("انتخاب خودکار: ".length);
    else return null;
    const parts: string[] = [];
    const chunk = /([\s\S]+?) (قطع|سالم) \(([0-9]+) اتصال\)(?:، |$)/g;
    let consumed = 0;
    let pm: RegExpExecArray | null;
    while ((pm = chunk.exec(partsFa)) !== null) {
      if (pm.index !== consumed) return null;
      consumed = pm.index + pm[0].length;
      parts.push(pm[1] + " " + (pm[2] === "قطع" ? "down" : "healthy") + " (" + pm[3] + " " + plural(num(pm[3]), "connection") + ")");
    }
    if (consumed !== partsFa.length || parts.length === 0) return null;
    let lineEn = name + " (" + strategy + "): " + mode + "; " + parts.join(", ");
    if (fallback) lineEn += " · Fallback: " + fallback;
    out.push(lineEn);
    changed = true;
  }
  return changed ? out.join("\n") : null;
}

function translateOnce(text: string): string | null {
  // Handle the shared "Bridge «name»: ..." prefix first, otherwise a generic
  // rule (e.g. "… is down. Use only …?") could swallow the prefix untranslated.
  const bridge = translateBridgeMessage(text);
  if (bridge !== null) return bridge;

  const rule = applyRules(text);
  if (rule !== null) return rule;

  const hint = translateHintSuffix(text);
  if (hint !== null) return hint;

  const autoSwitch = translateAutoSwitchNote(text);
  if (autoSwitch !== null) return autoSwitch;

  return translateExitSummary(text);
}

/** Rule + structural translation without the language check. */
function translate(text: string): string | null {
  const direct = translateOnce(text);
  if (direct !== null) return direct;
  const normalized = normalizeFa(text);
  if (normalized !== text) return translateOnce(normalized);
  return null;
}

/**
 * Translate a server-generated Persian event/note for display.
 * Persian UI returns the original string untouched; in English an unknown
 * string (or an unknown appended error/log tail) falls back to the original.
 */
export function runtimeT(text: string): string {
  if (currentUiLang() !== "en") return text;
  return translate(text) ?? t(text);
}
