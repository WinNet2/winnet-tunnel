import { describe, expect, it } from "vitest";
import { isDue } from "@/lib/scheduler";
import { zoneParts } from "@/lib/maintenance-types";

describe("scheduler isDue", () => {
  const tz = "Asia/Tehran";
  const now = new Date("2026-05-10T00:00:00Z"); // 03:30 local in Tehran

  it("computes hour and dayKey in the configured timezone", () => {
    const p = zoneParts(now, tz);
    expect(p.hour).toBe(3);
    expect(p.dayKey).toBe("2026-05-10");
  });

  it("daily: runs at/after the chosen hour and once per local day", () => {
    expect(isDue({ every: "daily", hour: 3, weekday: 1 }, 0, now, tz)).toBe(true);
    expect(isDue({ every: "daily", hour: 4, weekday: 1 }, 0, now, tz)).toBe(false);
    expect(isDue({ every: "daily", hour: 3, weekday: 1 }, now.getTime(), now, tz)).toBe(false);
    const yesterday = new Date("2026-05-09T20:00:00Z").getTime(); // 23:30 local previous day
    expect(isDue({ every: "daily", hour: 3, weekday: 1 }, yesterday, now, tz)).toBe(true);
  });

  it("weekly: runs only on the configured local weekday", () => {
    const wd = zoneParts(now, tz).weekday;
    expect(isDue({ every: "weekly", hour: 3, weekday: wd }, 0, now, tz)).toBe(true);
    expect(isDue({ every: "weekly", hour: 3, weekday: (wd + 1) % 7 }, 0, now, tz)).toBe(false);
  });

  it("hourly: runs when at least one hour has passed", () => {
    const hour = 3_600_000;
    expect(isDue({ every: "hourly", hour: 0, weekday: 0 }, now.getTime() - hour / 2, now, tz)).toBe(false);
    expect(isDue({ every: "hourly", hour: 0, weekday: 0 }, now.getTime() - hour, now, tz)).toBe(true);
  });
});
