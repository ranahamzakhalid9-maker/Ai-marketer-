import { describe, expect, it } from "vitest";
import { aggregate, buildPerformanceRecord, dueSnapshots, durationBucket, pickSnapshot, type ReelForAnalysis, type Snapshot } from "../analytics/performance";

const HOUR = 3600_000;
const reel = (over: Partial<ReelForAnalysis> = {}): ReelForAnalysis => ({
  id: "r1",
  topic: "t",
  pillar: "Education",
  hookType: "question",
  format: "talking_voiceover",
  targetAudience: "moms",
  durationSec: 28,
  caption: "Why does ghee matter? Order on WhatsApp.",
  hashtags: ["#a", "#b"],
  publishedAt: Date.UTC(2026, 0, 5, 14, 0), // Monday 14:00 UTC
  ...over,
});
const snap = (m: Snapshot["metrics"], label = "72h", followers: number | null = 1100): Snapshot => ({ label, ageHours: 72, capturedAt: 0, metrics: m, unavailable: [], followers });

describe("dueSnapshots", () => {
  it("returns only matured, uncaptured labels", () => {
    const pub = 1_000_000_000;
    expect(dueSnapshots(pub, [], pub + 2 * HOUR)).toEqual(["1h"]);
    expect(dueSnapshots(pub, ["1h"], pub + 30 * HOUR)).toEqual(["24h"]);
    expect(dueSnapshots(pub, ["1h", "24h"], pub + 30 * HOUR)).toEqual([]);
    expect(dueSnapshots(pub, [], pub + 400 * HOUR)).toHaveLength(5);
  });
});

describe("buildPerformanceRecord", () => {
  it("computes rates and keeps unavailable metrics null", () => {
    const r = buildPerformanceRecord(reel(), snap({ reach: 1000, likes: 50, comments: 10, shares: 20, saved: 40, ig_reels_avg_watch_time: 14000 }), "UTC", 1000);
    expect(r.rates.engagement).toBeCloseTo(0.12);
    expect(r.rates.save).toBeCloseTo(0.04);
    expect(r.rates.watchCompletion).toBeCloseTo(0.5);
    expect(r.followerDelta).toBe(100);
    expect(r.postedWeekday).toBe(1);
    expect(r.postedHour).toBe(14);
    expect(r.caption.startsWithQuestion).toBe(true);
    expect(r.caption.hasCallToAction).toBe(true);
  });
  it("does not invent engagement or watch time when metrics are missing", () => {
    const r = buildPerformanceRecord(reel(), snap({ reach: 500 }), "UTC", null);
    expect(r.rates.engagement).toBeNull();
    expect(r.rates.watchCompletion).toBeNull();
    expect(r.followerDelta).toBeNull();
  });
});

describe("aggregate", () => {
  it("compares groups against the overall median", () => {
    const mk = (id: string, pillar: string, reach: number) => buildPerformanceRecord(reel({ id, pillar }), snap({ reach, saved: reach / 10 }), "UTC", null);
    const a = aggregate([mk("1", "Education", 2000), mk("2", "Education", 3000), mk("3", "Promo", 500), mk("4", "Promo", 700)]);
    expect(a.byPillar[0]!.key).toBe("Education");
    expect(a.byPillar[0]!.reachVsOverall).toBeGreaterThan(1);
    expect(a.byPillar[1]!.reachVsOverall).toBeLessThan(1);
  });
});

describe("helpers", () => {
  it("buckets durations", () => {
    expect([10, 20, 40, 60].map(durationBucket)).toEqual(["<15s", "15-30s", "30-45s", "45s+"]);
  });
  it("picks the most mature snapshot", () => {
    expect(pickSnapshot([{ ...snap({}), ageHours: 24, label: "24h" }, { ...snap({}), ageHours: 168, label: "7d" }])?.label).toBe("7d");
  });
});
