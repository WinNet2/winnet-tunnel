import { describe, expect, it } from "vitest";
import { defaultConfig, type NodeRow } from "@/lib/types";
import { makeNodeBundle, parseBundle } from "@/lib/xray";

function node(): NodeRow {
  return {
    id: "abc12345",
    name: "Germany",
    ip: "1.2.3.4",
    uuid: "11111111-1111-4111-8111-111111111111",
    socksPort: 10810,
    enabled: true,
    note: "",
    trafficLimitGb: 0,
  };
}

describe("node bundle", () => {
  it("round-trips a v4 bundle (no report URL)", () => {
    const cfg = defaultConfig();
    cfg.cdn.providers.cloudflare.domain = "tun.example.com";
    const b = makeNodeBundle(cfg, node());
    expect(b.startsWith("WNT2.")).toBe(true);
    const parsed = parseBundle(b);
    expect(parsed).not.toBeNull();
    expect(parsed?.node).toEqual({ id: "abc12345", name: "Germany", uuid: "11111111-1111-4111-8111-111111111111" });
    expect(parsed?.report).toBeNull();
    expect(parsed?.cdn.providers.cloudflare.domain).toBe("tun.example.com");
  });

  it("accepts a v5 report URL and rejects garbage", () => {
    const cfg = defaultConfig();
    const parsed = parseBundle(makeNodeBundle(cfg, node(), "https://example.com/api/bridge-report"));
    expect(parsed?.report?.url).toBe("https://example.com/api/bridge-report");
    expect(parseBundle("not-a-bundle")).toBeNull();
    expect(parseBundle("WNT2.invalid")).toBeNull();
  });
});
