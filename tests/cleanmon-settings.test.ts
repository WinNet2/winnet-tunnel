import { describe, expect, it } from "vitest";
import { DEFAULT_CLEAN_SETTINGS, normalizeCleanSettings } from "@/lib/cleanmon";

describe("clean-IP settings", () => {
  it("uses the new defaults (top 3 candidates and thresholds)", () => {
    expect(DEFAULT_CLEAN_SETTINGS).toEqual({
      betterPct: 20, minGainMs: 10, confirmRounds: 3, cooldownMin: 10, maxCandidates: 3, blacklistMin: 30,
    });
    expect(normalizeCleanSettings({})).toEqual(DEFAULT_CLEAN_SETTINGS);
  });
  it("rounds and clamps bad values", () => {
    const s = normalizeCleanSettings({ betterPct: 999, minGainMs: -5, confirmRounds: 0, cooldownMin: 1e9, maxCandidates: 99, blacklistMin: -1 });
    expect(s.betterPct).toBe(90);
    expect(s.minGainMs).toBe(0);
    expect(s.confirmRounds).toBe(1);
    expect(s.cooldownMin).toBe(1440);
    expect(s.maxCandidates).toBe(10);
    expect(s.blacklistMin).toBe(0);
    expect(normalizeCleanSettings({ betterPct: "x", confirmRounds: null, blacklistMin: "" })).toEqual(DEFAULT_CLEAN_SETTINGS);
  });
});
