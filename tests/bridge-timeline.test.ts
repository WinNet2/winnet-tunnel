import { describe, expect, it } from "vitest";
import { buildBridgeTimeline } from "@/lib/bridge-timeline";

const at = (n: number) => new Date(2026, 0, 1, 0, n);
const base = { level: "warn", scope: "cdn", message: "بریج «DE»: CDN «Cloudflare» قطع شد" };

describe("bridge incident timeline", () => {
  it("joins CDN, protocol, clean-IP, and report events for one bridge only", () => {
    const events = [
      { ...base, id: 1, createdAt: at(1) },
      { ...base, id: 2, scope: "proto", message: "بریج «DE»: پروتکل XHTTP سوئیچ شد", createdAt: at(2) },
      { ...base, id: 3, scope: "cleanip", message: "آی‌پی تمیز برای بریج «DE» سوئیچ شد", createdAt: at(3) },
      { ...base, id: 4, scope: "report", message: "بریج «DE»: اتصال گزارش برقرار شد", createdAt: at(4) },
      { ...base, id: 5, scope: "cdn", message: "بریج «NL»: CDN قطع شد", createdAt: at(5) },
      { ...base, id: 6, scope: "auth", message: "ورود مدیر بریج «DE»", createdAt: at(6) },
    ];
    const out = buildBridgeTimeline(events, "DE", 20);
    expect(out.map((x) => x.id)).toEqual([4, 3, 2, 1]);
    expect(out[3].category).toBe("connectivity");
    expect(out[3].at).toBe(at(1).toISOString());
  });

  it("is empty for blank names and honors the limit", () => {
    const events = [1, 2, 3].map((id) => ({ ...base, id, createdAt: at(id) }));
    expect(buildBridgeTimeline(events, "", 10)).toEqual([]);
    expect(buildBridgeTimeline(events, "DE", 2).map((x) => x.id)).toEqual([3, 2]);
  });
});
