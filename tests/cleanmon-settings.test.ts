import { describe, expect, it } from "vitest";
import { DEFAULT_CLEAN_SETTINGS, normalizeCleanSettings } from "@/lib/cleanmon";
import { DEFAULT_CDN_SETTINGS, normalizeCdnSettings } from "@/lib/netmon";
import { DEFAULT_PROTO_SETTINGS, normalizeProtoSettings } from "@/lib/protomon";
import { DEFAULT_MAX_PING_MS, normalizeMaxPing } from "@/lib/cleanips";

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
  it("keeps CDN and protocol evaluation defaults identical to the existing logic", () => {
    expect(DEFAULT_CDN_SETTINGS).toEqual({ failRounds: 3, recoverRounds: 3, cooldownMin: 10 });
    expect(DEFAULT_PROTO_SETTINGS).toEqual({ betterPct: 20, minGainMs: 10, confirmRounds: 3, cooldownMin: 10 });
    expect(normalizeCdnSettings({})).toEqual(DEFAULT_CDN_SETTINGS);
    expect(normalizeProtoSettings({})).toEqual(DEFAULT_PROTO_SETTINGS);
  });
  it("clamps smart settings and scanner max ping", () => {
    expect(normalizeCdnSettings({ failRounds: 0, recoverRounds: 99, cooldownMin: -5 })).toEqual({ failRounds: 1, recoverRounds: 10, cooldownMin: 0 });
    expect(normalizeProtoSettings({ betterPct: 500, minGainMs: -1, confirmRounds: 99, cooldownMin: 9999 })).toEqual({ betterPct: 90, minGainMs: 0, confirmRounds: 10, cooldownMin: 1440 });
    expect(normalizeMaxPing(undefined)).toBe(DEFAULT_MAX_PING_MS);
    expect(normalizeMaxPing(5)).toBe(50);
    expect(normalizeMaxPing(99999)).toBe(5000);
    expect(normalizeMaxPing(350)).toBe(350);
  });
});
