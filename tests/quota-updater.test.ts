import { describe, expect, it } from "vitest";
import { quotaLevel, formatQuotaBytes } from "@/lib/quota";
import { crossedQuotaLevels, makeQuotaView, normalizeQuotaView, quotaPercent } from "@/lib/quota-view";
import { parseVersion, isNewerVersion } from "@/lib/updater";

const GB = 1024 ** 3;

describe("traffic quota", () => {
  it("warns at 80% and is full at 100%", () => {
    expect(quotaLevel(0, 1)).toBe(0);
    expect(quotaLevel(0.79 * GB, 1)).toBe(0);
    expect(quotaLevel(0.8 * GB, 1)).toBe(1);
    expect(quotaLevel(0.99 * GB, 1)).toBe(1);
    expect(quotaLevel(1 * GB, 1)).toBe(2);
    expect(quotaLevel(50 * GB, 1)).toBe(2);
  });

  it("treats 0 / negative limit as unlimited", () => {
    expect(quotaLevel(50 * GB, 0)).toBe(0);
    expect(quotaLevel(50 * GB, -1)).toBe(0);
  });

  it("formats bytes", () => {
    expect(formatQuotaBytes(0)).toBe("0 B");
    expect(formatQuotaBytes(GB)).toBe("1.00 GB");
  });

  it("computes display percentages and crossed thresholds", () => {
    expect(quotaPercent(0.5 * GB, 1)).toBeCloseTo(50);
    expect(quotaPercent(2 * GB, 1)).toBe(100);
    expect(quotaPercent(GB, 0)).toBeNull();
    expect(crossedQuotaLevels(0, 1)).toEqual([1]);
    expect(crossedQuotaLevels(0, 2)).toEqual([1, 2]);
    expect(crossedQuotaLevels(1, 2)).toEqual([2]);
    expect(crossedQuotaLevels(2, 0)).toEqual([]);
    expect(makeQuotaView("DE", 0.8 * GB, 1)).toMatchObject({ name: "DE", limitGb: 1, level: 1 });
    expect(normalizeQuotaView({ name: "DE", usedBytes: GB, limitGb: 1, level: 0 })).toMatchObject({ level: 2, pct: 100 });
    expect(normalizeQuotaView(null)).toBeNull();
    expect(normalizeQuotaView({ name: "bad" })).toBeNull();
  });
});

describe("version comparison", () => {
  it("parses leading v and compares numerically", () => {
    expect(parseVersion("v26.11.9")).toEqual([26, 11, 9]);
    expect(isNewerVersion("1.2.0", "1.1.9")).toBe(true);
    expect(isNewerVersion("1.10.0", "1.9.0")).toBe(true);
    expect(isNewerVersion("1.1.0", "1.1.0")).toBe(false);
    expect(isNewerVersion("1.0.9", "1.1.0")).toBe(false);
    expect(isNewerVersion("26.11.9", "26.10.1")).toBe(true);
  });
});
