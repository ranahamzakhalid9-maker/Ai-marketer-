import { describe, expect, it } from "vitest";
import { nextSlots, zonedToUtc, localParts } from "../scheduler";

const cfg = { preferredDays: [1, 2, 3, 4, 5], preferredTimes: ["19:00"], timezone: "Asia/Karachi", maxReelsPerDay: 1 };

describe("scheduler", () => {
  it("converts local time to UTC (Karachi is UTC+5, no DST)", () => {
    expect(new Date(zonedToUtc(2026, 3, 2, 19, 0, "Asia/Karachi")).toISOString()).toBe("2026-03-02T14:00:00.000Z");
  });

  it("handles DST in New York", () => {
    expect(new Date(zonedToUtc(2026, 1, 15, 9, 0, "America/New_York")).toISOString()).toBe("2026-01-15T14:00:00.000Z");
    expect(new Date(zonedToUtc(2026, 7, 15, 9, 0, "America/New_York")).toISOString()).toBe("2026-07-15T13:00:00.000Z");
  });

  it("returns only preferred weekdays, strictly in the future, in order", () => {
    const from = new Date("2026-03-06T10:00:00Z"); // Friday
    const slots = nextSlots(cfg, 4, from);
    expect(slots).toHaveLength(4);
    for (const t of slots) {
      expect(t).toBeGreaterThan(from.getTime());
      expect(cfg.preferredDays).toContain(localParts(cfg.timezone, new Date(t)).dow);
    }
    expect([...slots].sort((a, b) => a - b)).toEqual(slots);
    expect(new Date(slots[0]!).toISOString()).toBe("2026-03-06T14:00:00.000Z");
    expect(new Date(slots[1]!).toISOString()).toBe("2026-03-09T14:00:00.000Z"); // skips the weekend
  });

  it("skips a slot that has already passed today", () => {
    const from = new Date("2026-03-06T15:00:00Z"); // 20:00 Karachi, after 19:00
    expect(new Date(nextSlots(cfg, 1, from)[0]!).toISOString()).toBe("2026-03-09T14:00:00.000Z");
  });

  it("respects the per-day cap and does not reuse taken slots", () => {
    const from = new Date("2026-03-06T00:00:00Z");
    const first = nextSlots(cfg, 1, from)[0]!;
    const next = nextSlots(cfg, 1, from, [first])[0]!;
    expect(next).not.toBe(first);
    expect(localParts(cfg.timezone, new Date(next)).key).not.toBe(localParts(cfg.timezone, new Date(first)).key);
  });

  it("allows several slots per day when the cap is higher", () => {
    const c = { ...cfg, preferredTimes: ["09:00", "19:00"], maxReelsPerDay: 2 };
    const s = nextSlots(c, 2, new Date("2026-03-06T00:00:00Z"));
    expect(localParts(c.timezone, new Date(s[0]!)).key).toBe(localParts(c.timezone, new Date(s[1]!)).key);
  });
});
