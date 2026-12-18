import { afterEach, describe, expect, it } from "vitest";
import { setServerLang } from "@/lib/i18n";
import { runtimeT } from "@/lib/i18n-runtime";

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

  it("keeps Persian untouched and falls back for unknown strings", () => {
    setServerLang("fa");
    const fa = "بریج «DE»: پروتکل با تأیید پنل به XHTTP تغییر کرد";
    expect(runtimeT(fa)).toBe(fa);
    setServerLang("en");
    expect(runtimeT("some unknown message")).toBe("some unknown message");
  });
});
