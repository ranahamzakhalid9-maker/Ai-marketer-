import { localParts } from "@/lib/scheduler";

/**
 * Pure analytics: turning raw Reel + insight data into the performance database records and the
 * aggregates the learning agent reasons over. No I/O, fully unit tested.
 * Missing metrics stay null: we never assume a metric exists for every account or media type.
 */

export const METRICS = ["reach", "views", "likes", "comments", "shares", "saved", "total_interactions", "ig_reels_avg_watch_time", "ig_reels_video_view_total_time"] as const;
export type MetricName = (typeof METRICS)[number];
export type Metrics = Partial<Record<MetricName, number | null>>;

export interface Snapshot {
  label: string;
  ageHours: number;
  capturedAt: number;
  metrics: Metrics;
  unavailable: string[];
  followers: number | null;
}

export const SNAPSHOT_AGES: { label: string; hours: number }[] = [
  { label: "1h", hours: 1 },
  { label: "24h", hours: 24 },
  { label: "72h", hours: 72 },
  { label: "7d", hours: 168 },
  { label: "14d", hours: 336 },
];

/** Snapshot labels that are due now but not yet captured. */
export function dueSnapshots(publishedAt: number, captured: string[], now = Date.now()): string[] {
  const age = (now - publishedAt) / 3600_000;
  return SNAPSHOT_AGES.filter((s) => age >= s.hours && !captured.includes(s.label)).map((s) => s.label);
}

export interface ReelForAnalysis {
  id: string;
  topic: string;
  pillar: string;
  hookType: string;
  format: string;
  product?: string;
  targetAudience: string;
  experiment?: string | null;
  durationSec: number;
  caption: string;
  hashtags: string[];
  publishedAt: number;
}

export interface PerfRecord {
  reelId: string;
  topic: string;
  pillar: string;
  hookType: string;
  format: string;
  product: string | null;
  audience: string;
  experiment: string | null;
  durationSec: number;
  durationBucket: "<15s" | "15-30s" | "30-45s" | "45s+";
  caption: { length: number; hashtagCount: number; startsWithQuestion: boolean; hasCallToAction: boolean };
  hashtags: string[];
  postedWeekday: number;
  postedHour: number;
  measuredAt: string; // snapshot label used
  metrics: Metrics;
  rates: { engagement: number | null; save: number | null; share: number | null; watchCompletion: number | null };
  followersAtPost: number | null;
  followerDelta: number | null;
}

const CTA_RE = /\b(order|dm|message|whatsapp|call|visit|shop|buy|book|link in bio|comment|save|share|follow|tag)\b/i;

const rate = (num: number | null | undefined, den: number | null | undefined) => (num == null || !den ? null : num / den);

export function durationBucket(sec: number): PerfRecord["durationBucket"] {
  return sec < 15 ? "<15s" : sec < 30 ? "15-30s" : sec < 45 ? "30-45s" : "45s+";
}

/** Pick the most mature snapshot (latest label captured) for comparing Reels on equal footing. */
export function pickSnapshot(snaps: Snapshot[], label?: string): Snapshot | null {
  if (!snaps.length) return null;
  if (label) return snaps.find((s) => s.label === label) ?? null;
  return [...snaps].sort((a, b) => b.ageHours - a.ageHours)[0] ?? null;
}

export function buildPerformanceRecord(r: ReelForAnalysis, snap: Snapshot, tz: string, followersAtPost: number | null): PerfRecord {
  const m = snap.metrics;
  const interactions = (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saved ?? 0);
  const hasAnyInteraction = ["likes", "comments", "shares", "saved"].some((k) => m[k as MetricName] != null);
  const local = localParts(tz, new Date(r.publishedAt));
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(r.publishedAt)));
  const firstLine = r.caption.trim().split("\n")[0] ?? "";
  return {
    reelId: r.id,
    topic: r.topic,
    pillar: r.pillar,
    hookType: r.hookType,
    format: r.format,
    product: r.product ?? null,
    audience: r.targetAudience,
    experiment: r.experiment ?? null,
    durationSec: r.durationSec,
    durationBucket: durationBucket(r.durationSec),
    caption: { length: r.caption.length, hashtagCount: r.hashtags.length, startsWithQuestion: /\?\s*$/.test(firstLine) || /^(why|how|what|did you|do you|are you|is)\b/i.test(firstLine), hasCallToAction: CTA_RE.test(r.caption) },
    hashtags: r.hashtags,
    postedWeekday: local.dow,
    postedHour: hour,
    measuredAt: snap.label,
    metrics: m,
    rates: {
      engagement: hasAnyInteraction ? rate(interactions, m.reach) : null,
      save: rate(m.saved, m.reach),
      share: rate(m.shares, m.reach),
      watchCompletion: m.ig_reels_avg_watch_time != null && r.durationSec > 0 ? Math.min(1, m.ig_reels_avg_watch_time / 1000 / r.durationSec) : null,
    },
    followersAtPost,
    followerDelta: followersAtPost != null && snap.followers != null ? snap.followers - followersAtPost : null,
  };
}

export interface GroupStat {
  key: string;
  n: number;
  medianReach: number | null;
  medianEngagement: number | null;
  medianSaveRate: number | null;
  medianShareRate: number | null;
  /** Reach relative to the median of ALL measured Reels (1.0 = typical). */
  reachVsOverall: number | null;
}

const median = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
};

export function groupBy(records: PerfRecord[], key: (r: PerfRecord) => string): GroupStat[] {
  const overall = median(records.map((r) => r.metrics.reach));
  const groups = new Map<string, PerfRecord[]>();
  for (const r of records) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return [...groups.entries()]
    .map(([k, rs]) => {
      const mr = median(rs.map((r) => r.metrics.reach));
      return {
        key: k,
        n: rs.length,
        medianReach: mr,
        medianEngagement: median(rs.map((r) => r.rates.engagement)),
        medianSaveRate: median(rs.map((r) => r.rates.save)),
        medianShareRate: median(rs.map((r) => r.rates.share)),
        reachVsOverall: mr != null && overall ? mr / overall : null,
      };
    })
    .sort((a, b) => (b.medianReach ?? 0) - (a.medianReach ?? 0));
}

export function aggregate(records: PerfRecord[]) {
  return {
    count: records.length,
    overallMedianReach: median(records.map((r) => r.metrics.reach)),
    byPillar: groupBy(records, (r) => r.pillar),
    byHookType: groupBy(records, (r) => r.hookType),
    byFormat: groupBy(records, (r) => r.format),
    byDuration: groupBy(records, (r) => r.durationBucket),
    byWeekday: groupBy(records, (r) => String(r.postedWeekday)),
    byProduct: groupBy(records.filter((r) => r.product), (r) => r.product!),
  };
}

/** Minimum evidence before the AI may state conclusions. Below this we report "insufficient data". */
export const MIN_MEASURED_REELS = 3;
