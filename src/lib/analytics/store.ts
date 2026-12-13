import "server-only";
import { reelsCol, type ReelDoc } from "@/lib/reels";
import { getAutomationSettings } from "@/lib/usage";
import { buildPerformanceRecord, pickSnapshot, type PerfRecord, type Snapshot } from "./performance";

export interface MeasuredReel {
  id: string;
  reel: ReelDoc;
  snapshots: Snapshot[];
  record: PerfRecord | null;
}

/** Loads every published Reel with its snapshots and derived performance record (the performance database view). */
export async function loadMeasuredReels(wid: string, label?: string): Promise<MeasuredReel[]> {
  const tz = (await getAutomationSettings(wid)).timezone;
  const q = await reelsCol(wid).where("status", "==", "published").orderBy("updatedAt", "desc").limit(100).get();
  const out: MeasuredReel[] = [];
  for (const d of q.docs) {
    const reel = d.data() as ReelDoc;
    const snaps = (await d.ref.collection("insights").get()).docs.map((x) => x.data() as Snapshot);
    const snap = pickSnapshot(snaps, label);
    let record: PerfRecord | null = null;
    if (snap && reel.script && reel.publish?.publishedAt) {
      // Followers at time of posting = the earliest snapshot's follower count (closest we can observe).
      const earliest = [...snaps].sort((a, b) => a.ageHours - b.ageHours)[0];
      record = buildPerformanceRecord(
        {
          id: d.id,
          topic: reel.idea.topic,
          pillar: reel.idea.pillar,
          hookType: reel.idea.hookType,
          format: reel.idea.format,
          product: reel.idea.product,
          targetAudience: reel.idea.targetAudience,
          experiment: reel.experiment,
          durationSec: reel.assets?.durationSec ?? 0,
          caption: reel.script.caption,
          hashtags: reel.script.hashtags,
          publishedAt: reel.publish.publishedAt,
        },
        snap,
        tz,
        earliest?.followers ?? null,
      );
    }
    out.push({ id: d.id, reel, snapshots: snaps, record });
  }
  return out;
}
