import { describe, expect, it } from "vitest";
import { currentUiLang, i18nT, setServerLang } from "@/lib/i18n";
import { EN_UI } from "@/lib/i18n-en";
import { DEF_NOTIF, NOTIF_HINT, NOTIF_LABEL, normalizeNotif, notifCategory } from "@/lib/notif-types";

describe("notification categories", () => {
  it("keeps CDN/protocol disconnects and recoveries separate from success/warning levels", () => {
    expect(notifCategory("warn", "cdn", "بریج «DE»: CDN «Cloudflare» قطع شد (کد 522)")).toBe("connectivity");
    expect(notifCategory("ok", "cdn", "بریج «DE»: CDN «Cloudflare» برگشت")).toBe("connectivity");
    expect(notifCategory("warn", "proto", "بریج «DE»: پروتکل VLESS · WebSocket · TLS قطع شد (کد timeout)")).toBe("connectivity");
    expect(notifCategory("ok", "proto", "بریج «DE»: پروتکل VLESS · XHTTP · TLS برگشت")).toBe("connectivity");
    expect(notifCategory("warn", "cdn", "بریج «DE»: CDN «Cloudflare» قطع است؛ Cloudflare با 120 ms بهترین گزینه‌ی سالم است؛ تانل CDN به «Cloudflare» سوئیچ شد")).toBe("connectivity");
  });

  it("puts pending switch suggestions in their own category", () => {
    expect(notifCategory("info", "proto", "پیشنهاد سوئیچ پروتکل · DE؛ از نوتیفیکیشن‌ها یا تلگرام تأیید یا رد کنید.")).toBe("suggest");
    expect(notifCategory("info", "cdn", "پیشنهاد سوئیچ CDN · DE؛ از نوتیفیکیشن‌ها یا تلگرام تأیید یا رد کنید.")).toBe("suggest");
  });

  it("categorizes clean-IP auto switches and monitor failures", () => {
    expect(notifCategory("ok", "cleanip", "آی‌پی تمیز cloudflare بریج «DE» به 1.2.3.4 سوئیچ شد (120 ms)")).toBe("cleanip");
    expect(notifCategory("warn", "cleanip", "مانیتور آی‌پی تمیز ناموفق بود: timeout")).toBe("cleanip");
    expect(notifCategory("info", "cleanip", "آی‌پی تمیز 1.2.3.4 بریج «DE» دستی اعمال شد")).toBe("info");
    expect(notifCategory("info", "cleanip", "تنظیمات سوئیچ خودکار آی‌پی تمیز بریج «DE» ذخیره شد")).toBe("info");
  });

  it("keeps errors/warnings in system and normal successes/logs in panel-only info", () => {
    expect(notifCategory("error", "apply", "اعمال تنظیمات رد شد: پورت تکراری")).toBe("system");
    expect(notifCategory("warn", "update", "نسخه‌ی جدید پنل موجود است: 1.7.0 (نصب‌شده: 1.6.4).")).toBe("system");
    expect(notifCategory("warn", "quota", "سقف ترافیک لوکیشن «DE» پر شد.")).toBe("system");
    expect(notifCategory("warn", "exit", "خروجی «DE» حذف شد")).toBe("system");
    expect(notifCategory("ok", "backup", "بکاپ دیتابیس ساخته شد (db.sql.gz, 2 MB)")).toBe("info");
    expect(notifCategory("info", "system", "تنظیمات نوع اعلان‌ها ذخیره شد")).toBe("info");
    expect(notifCategory("info", "cdn", "تنظیمات هوشمند سوئیچ خودکار CDN بریج «DE» ذخیره شد")).toBe("info");
  });
});

describe("notification preferences", () => {
  it("defaults every panel category and only operational Telegram categories", () => {
    expect(DEF_NOTIF.panel).toEqual({ suggest: true, connectivity: true, cleanip: true, system: true, info: true });
    expect(DEF_NOTIF.telegram).toEqual({ suggest: true, connectivity: true, cleanip: true, system: true });
    expect("info" in DEF_NOTIF.telegram).toBe(false);
  });

  it("normalizes new category preferences independently", () => {
    const n = normalizeNotif({
      panel: { suggest: false, connectivity: true, cleanip: false, system: true, info: false },
      telegram: { suggest: false, connectivity: true, cleanip: true, system: false, info: true },
    });
    expect(n.panel).toEqual({ suggest: false, connectivity: true, cleanip: false, system: true, info: false });
    expect(n.telegram).toEqual({ suggest: false, connectivity: true, cleanip: true, system: false });
  });

  it("migrates compatible legacy toggles into the new categories", () => {
    const old = {
      panel: { suggestProto: false, suggestCdn: true, ok: false, warn: false, error: false, info: false },
      telegram: { suggestProto: false, suggestCdn: false, ok: false, warn: true, error: false, info: true },
    };
    expect(normalizeNotif(old)).toEqual({
      panel: { suggest: true, connectivity: true, cleanip: true, system: false, info: false },
      telegram: { suggest: false, connectivity: true, cleanip: true, system: false },
    });
    expect(normalizeNotif(null)).toEqual(DEF_NOTIF);
  });
});

describe("notification category copy", () => {
  it("has English labels and responsive-friendly hints", () => {
    setServerLang("en");
    expect(currentUiLang()).toBe("en");
    expect(EN_UI[NOTIF_LABEL.connectivity]).toBe("CDN and protocol connection loss and recovery");
    expect(i18nT(NOTIF_LABEL.connectivity)).toBe("CDN and protocol connection loss and recovery");
    expect(i18nT(NOTIF_HINT.connectivity)).toContain("tunnel, and outbound");
    expect(i18nT(NOTIF_LABEL.cleanip)).toBe("Clean IP switching");
    expect(i18nT(NOTIF_LABEL.info)).toBe("Info events");
    setServerLang("fa");
  });
});

