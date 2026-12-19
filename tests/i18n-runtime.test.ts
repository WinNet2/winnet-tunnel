import { afterEach, describe, expect, it } from "vitest";
import { i18nT, setServerLang } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";
import { protoAutoSwitchText } from "@/lib/protomon";

afterEach(() => setServerLang("fa"));

describe("runtime i18n", () => {
  it("translates clean-IP switch events and evaluations", () => {
    setServerLang("en");
    const out = runtimeT(
      "آی‌پی تمیز cloudflare/xhttp بریج «DE» به 1.2.3.4 سوئیچ شد؛ ارزیابی: 1.2.3.4 با میانه‌ی ۳ نمونه 120 ms در ۳ راند پیاپی از 5.6.7.8 (250 ms) بهتر بود.",
    );
    expect(out).toContain("Clean IP cloudflare/xhttp for bridge «DE» was switched to 1.2.3.4");
    expect(out).toContain("median of 3 samples of 120 ms");
    expect(out).toContain("3 consecutive rounds");
  });

  it("translates protocol and CDN approval results with their evaluation", () => {
    setServerLang("en");
    const proto = runtimeT(
      "بریج «DE»: پروتکل با تأیید پنل به VLESS · XHTTP · TLS تغییر کرد — VLESS · XHTTP · TLS (میانه‌ی ۳ نمونه: 120 ms) از VLESS · WebSocket · TLS (250 ms (میانه‌ی ۳ نمونه)) بهتر است.",
    );
    expect(proto).toContain("Bridge «DE»: Protocol was changed");
    expect(proto).toContain("with approval by panel");
    expect(proto).toContain("median of 3 samples: 120 ms");

    const cdn = runtimeT(
      "بریج «DE»: با تأیید تلگرام فقط از Cloudflare استفاده می‌شود — Cloudflare قطع است. فقط از Cloudflare استفاده شود؟",
    );
    expect(cdn).toContain("Bridge «DE»: With approval by Telegram");
    expect(cdn).toContain("Cloudflare is down. Use only Cloudflare?");
  });

  it("translates clean-IP confirmation and cooldown notes", () => {
    setServerLang("en");
    expect(runtimeT("1.2.3.4 (میانه‌ی ۳ نمونه: 120 ms) از 5.6.7.8 (250 ms) بهتر است؛ تأیید ۲ از ۳ راند.")).toContain(
      "confirmation 2 of 3 rounds",
    );
    expect(runtimeT("تغییر لازم است؛ تا ۱۰ دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل IP.")).toContain("10 minutes");
    expect(runtimeT("سوئیچ خودکار به 1.2.3.4 (120 ms) — ارزیابی: 1.2.3.4 با میانه‌ی ۳ نمونه 120 ms در ۳ راند پیاپی از 5.6.7.8 (250 ms) بهتر بود.")).toContain(
      "Auto-switched to 1.2.3.4",
    );
  });

  it("translates resource labels and admin copy from the UI dictionary", () => {
    setServerLang("en");
    expect(i18nT("منابع سیستم")).toBe("System resources");
    expect(i18nT("وضعیت لحظه‌ای سرور")).toBe("Live server status");
    expect(i18nT("همه‌ی مدیران پنل دسترسی کامل دارند. برای هر نفر یک حساب جدا با 2FA بسازید تا بتوانید دسترسی‌اش را جدا ببندید.")).toContain("All panel admins have full access");
  });
  it("translates update step titles, details and errors", () => {
    setServerLang("en");
    expect(runtimeT("دریافت سورس جدید از گیت‌هاب")).toBe("Download new source from GitHub");
    expect(runtimeT("بیلد با موفقیت انجام شد")).toBe("Build completed successfully");
    expect(runtimeT("نسخه 1.5.0")).toBe("Version 1.5.0");
    expect(runtimeT("SHA-256 معتبر")).toBe("SHA-256 verified");
    expect(runtimeT("کانفیگ فعلی با باینری جدید تست نشد: bad")).toBe("Current config failed with the new binary: bad");
    expect(runtimeT("دریافت سورس (exit 1):\nboom")).toBe("Fetching source (exit 1):\nboom");
  });
  it("translates outbound labels and configurable thresholds", () => {
    setServerLang("en");
    expect(runtimeT("خروجی مستقیم همین سرور")).toBe("Direct outbound from this server");
    expect(runtimeT("بالانسر · DE (Round robin)")).toBe("Balancer · DE (Round robin)");
    expect(runtimeT("1.2.3.4 (میانه‌ی ۳ نمونه: 120 ms) به‌اندازه‌ی کافی از 5.6.7.8 (250 ms) سریع‌تر نیست (حداقل ۳۰٪ و ۱۵ ms).")).toContain("at least 30% and 15 ms");
    expect(runtimeT("تغییر لازم است؛ تا ۱۵ دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل IP.")).toContain("wait 15 minutes");
    expect(runtimeT("همه‌ی کاندیدهای موجود موقتاً در لیست سیاه هستند")).toBe("All available candidates are temporarily blacklisted");
  });
  it("keeps Persian untouched and falls back for unknown strings", () => {
    setServerLang("fa");
    const fa = "بریج «DE»: پروتکل با تأیید پنل به XHTTP تغییر کرد";
    expect(runtimeT(fa)).toBe(fa);
    setServerLang("en");
    expect(runtimeT("some unknown message")).toBe("some unknown message");
  });

  it("translates new shared clean-IP, smart settings and scanner notes", () => {
    setServerLang("en");
    expect(runtimeT("آی‌پی تمیز 1.2.3.4 بریج «DE» دستی اعمال شد")).toBe("Clean IP 1.2.3.4 for bridge «DE» was applied manually");
    expect(runtimeT("آی‌پی تمیز دستی بریج «DE» پاک شد؛ 1.2.3.4 از لیست اسکن‌شده انتخاب شد")).toContain("was cleared; 1.2.3.4 was selected from the scanned list");
    expect(runtimeT("سوئیچ خودکار آی‌پی تمیز بریج «DE» روشن شد")).toBe("Clean-IP auto-switch for bridge «DE» was enabled");
    expect(runtimeT("تنظیمات هوشمند سوئیچ خودکار CDN بریج «DE» ذخیره شد")).toBe("CDN auto-switch smart settings for bridge «DE» were saved");
    expect(runtimeT("تنظیمات هوشمند سوئیچ خودکار پروتکل بریج «DE» ذخیره شد")).toContain("Protocol auto-switch smart settings");
    expect(runtimeT("آی‌پی فعلی سالم است")).toBe("Current clean IP is healthy");
    expect(runtimeT("ارزیابی: 1.2.3.4 با میانه‌ی ۳ نمونه 120 ms انتخاب شد.")).toBe("Evaluation: 1.2.3.4 was selected with a median of 3 samples of 120 ms.");
    expect(runtimeT("تغییر لازم است؛ تا ۵ دقیقه بعد از آخرین سوئیچ صبر می‌شود مگر قطع کامل CDN.")).toContain("5 minutes");
    expect(runtimeT("یک اسکن در حال اجراست؛ کمی بعد دوباره تلاش کنید.")).toBe("A scan is already running; try again shortly.");
  });

  it("translates per-CDN clean-IP messages and quota enforcement notices", () => {
    setServerLang("en");
    expect(runtimeT("آی‌پی تمیز 1.2.3.4 (Cloudflare) بریج «DE» دستی اعمال شد")).toBe("Clean IP 1.2.3.4 (Cloudflare) for bridge «DE» was applied manually");
    expect(runtimeT("آی‌پی تمیز دستی Cloudflare بریج «DE» پاک شد؛ 5.6.7.8 از لیست اسکن‌شده انتخاب شد")).toBe("Manual clean IP for Cloudflare on bridge «DE» was cleared; 5.6.7.8 was selected from its scanned list");
    expect(runtimeT("این آی‌پی در لیست آی‌پی‌های تمیز ArvanCloud نیست؛ ابتدا از صفحه‌ی اسکنر همان CDN آن را اسکن کنید.")).toContain("not in the clean-IP list for ArvanCloud");
    expect(runtimeT("محدودیت ترافیک لوکیشن «DE» برداشته شد و لوکیشن دوباره فعال شد.")).toBe("The traffic limit for location «DE» was lifted and the location was re-enabled.");
    expect(runtimeT("سقف ترافیک این لوکیشن پر شده است؛ برای فعال‌سازی دوباره، سقف را افزایش دهید یا شمارنده را صفر کنید.")).toContain("traffic limit has been reached");
  });

  it("formats the concise Telegram protocol auto-switch notice without latency details", () => {
    const msg = protoAutoSwitchText("هلند", "xhttp", "ws");
    expect(msg).toBe("بریج «هلند»: بر اساس آخرین تست، پروتکل XHTTP از WebSocket بهتر بوده و سوئیچ به این پروتکل انجام شد.");
    expect(msg).not.toMatch(/ms|راند|میانه|VLESS/);
    expect(protoAutoSwitchText("هلند", "httpupgrade", null)).toContain("پروتکل HTTPUpgrade بهترین گزینه بوده");
    setServerLang("en");
    expect(runtimeT(msg)).toBe("Bridge «هلند»: Based on the latest test, XHTTP was better than WebSocket, and the tunnel was switched to this protocol.");
  });
});
