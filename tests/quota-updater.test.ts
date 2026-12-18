import { describe, expect, it } from "vitest";
import { quotaLevel, formatQuotaBytes } from "@/lib/quota";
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
