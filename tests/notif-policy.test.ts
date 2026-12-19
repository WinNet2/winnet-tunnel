import { afterEach, describe, expect, it } from "vitest";
import { i18nT, setServerLang } from "@/lib/i18n";
import {
  DEF_NOTIF_POLICY,
  NOTIF_KEYS,
  NOTIF_SAMPLE,
  isQuietHour,
  normalizeNotifPolicy,
  notifBypassesQuiet,
} from "@/lib/notif-types";
import { formatTelegramDigest, type TelegramDigestItem } from "@/lib/telegram";

afterEach(() => setServerLang("fa"));

describe("Telegram quiet hours", () => {
  it("normalizes bounds and supports an overnight window", () => {
    expect(normalizeNotifPolicy(null)).toEqual(DEF_NOTIF_POLICY);
    const p = normalizeNotifPolicy({ quietEnabled: true, quietStart: 23, quietEnd: 7 });
    expect(isQuietHour(23, p)).toBe(true);
    expect(isQuietHour(0, p)).toBe(true);
    expect(isQuietHour(6, p)).toBe(true);
    expect(isQuietHour(7, p)).toBe(false);
    expect(isQuietHour(22, p)).toBe(false);
    const day = normalizeNotifPolicy({ quietEnabled: true, quietStart: 2, quietEnd: 5 });
    expect(isQuietHour(1, day)).toBe(false);
    expect(isQuietHour(2, day)).toBe(true);
    expect(isQuietHour(5, day)).toBe(false);
  });

  it("disables quiet hours when bounds are equal or the toggle is off", () => {
    expect(isQuietHour(3, { quietEnabled: true, quietStart: 3, quietEnd: 3 })).toBe(false);
    expect(isQuietHour(3, { quietEnabled: false, quietStart: 0, quietEnd: 23 })).toBe(false);
    expect(normalizeNotifPolicy({ quietEnabled: true, quietStart: 99, quietEnd: -4 })).toEqual({
      quietEnabled: true,
      quietStart: 23,
      quietEnd: 0,
    });
  });

  it("always lets connectivity and error-level alerts bypass the quiet window", () => {
    expect(notifBypassesQuiet("connectivity", "warn")).toBe(true);
    expect(notifBypassesQuiet("system", "error")).toBe(true);
    expect(notifBypassesQuiet("cleanip", "ok")).toBe(false);
    expect(notifBypassesQuiet("system", "warn")).toBe(false);
  });

  it("has a sample and English copy for every category", () => {
    setServerLang("en");
    for (const key of NOTIF_KEYS) {
      expect(NOTIF_SAMPLE[key].length).toBeGreaterThan(10);
      expect(i18nT(NOTIF_SAMPLE[key])).toContain("Test message");
    }
  });
});

describe("Telegram digest", () => {
  const item = (over: Partial<TelegramDigestItem> = {}): TelegramDigestItem => ({
    category: "connectivity",
    level: "warn",
    scope: "cdn",
    message: "CDN sample is down",
    count: 1,
    firstAt: 1,
    lastAt: 2,
    ...over,
  });

  it("summarizes repeated events and keeps the total count", () => {
    const text = formatTelegramDigest([
      item({ count: 3 }),
      item({ category: "cleanip", level: "ok", message: "IP switched", count: 2 }),
    ]);
    expect(text).toContain("(5 رخداد)");
    expect(text).toContain("×3");
    expect(text).toContain("×2");
    expect(text).toContain("IP switched");
  });

  it("caps oversized digests below Telegram's message limit", () => {
    const rows = Array.from({ length: 80 }, (_, i) => item({ message: `${i} ` + "x".repeat(260) }));
    const text = formatTelegramDigest(rows);
    expect(text.length).toBeLessThanOrEqual(3900);
    expect(text).toContain("عنوان دیگر");
  });
});
