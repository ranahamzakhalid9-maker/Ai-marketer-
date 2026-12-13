import "server-only";
import { runAgent } from "@/lib/ai/run-agent";
import { LearningSchema, type Learning } from "@/lib/domain";
import { latestLearning, latestStrategy, saveLearning } from "@/lib/brain-store";
import { loadMeasuredReels } from "@/lib/analytics/store";
import { MIN_MEASURED_REELS, aggregate } from "@/lib/analytics/performance";

const SYSTEM = `You are the Performance Analytics and Learning agent for an Instagram Reels marketing department.

You receive REAL per-Reel performance records (a performance database) and deterministic aggregates computed from them. Find what actually separates stronger Reels from weaker ones and explain WHY, so the next Reels are fresh concepts built on the same underlying qualities.

Rules:
- Evidence only. A pattern needs at least 2 Reels behind it; cite the Reels/numbers in "evidence". Single Reels are anecdotes, not patterns. Say so in caveats.
- Distinguish correlation from cause. Consider confounds: posting time/weekday, duration, product, hook, topic novelty, small samples. Never claim a guaranteed result.
- Do not assume metrics exist. A null metric is unknown, not zero. If watch-time or shares are missing, do not reason about them.
- "why" must be about the underlying quality (e.g. "answers a specific purchase objection, which viewers save for later"), not "it was good".
- Never recommend repeating a Reel. guidanceForNextReels must describe fresh concepts that apply the qualities that worked, and avoid what underperformed.
- experimentsToRun: change ONE variable at a time; base them on open questions in the data (e.g. conflicting signals, untested hook types or lengths).
- confidence: insufficient_data (<3 Reels), low (3-5 or noisy), medium (6-12 with a consistent signal), high (13+ and a consistent signal across several groups).
- pillarAdjustments only when evidence supports; otherwise "keep".`;

export async function runLearning(wid: string, jobRef?: string): Promise<{ learningId: string | null; skipped?: string; confidence?: string }> {
  const measured = (await loadMeasuredReels(wid)).filter((m) => m.record && m.record.metrics.reach != null);
  const records = measured.map((m) => m.record!);

  if (records.length < MIN_MEASURED_REELS) {
    const l: Learning = {
      summary: `Only ${records.length} published Reel${records.length === 1 ? " has" : "s have"} measurable insights. At least ${MIN_MEASURED_REELS} are needed before any pattern can be separated from chance, so no conclusions are drawn yet.`,
      confidence: "insufficient_data",
      winningPatterns: [],
      weakPatterns: [],
      experimentsToRun: [],
      pillarAdjustments: [],
      guidanceForNextReels: ["Keep exploring: vary hook types and formats across the next Reels so the first comparison has something to compare."],
      caveats: ["No statistical conclusions are possible with this sample."],
    };
    const prev = await latestLearning(wid);
    if (prev && prev.reelsAnalysed === records.length && prev.data.confidence === "insufficient_data") return { learningId: null, skipped: "No new data since the last analysis" };
    return { learningId: await saveLearning(wid, l, { reelsAnalysed: records.length }), confidence: l.confidence };
  }

  // Skip (and spend nothing) if nothing changed since the last analysis.
  const prev = await latestLearning(wid);
  const newest = Math.max(...measured.flatMap((m) => m.snapshots.map((s) => s.capturedAt)));
  if (prev && prev.createdAt > newest && prev.reelsAnalysed === records.length) return { learningId: null, skipped: "No new insight data since the last analysis" };

  const strategy = await latestStrategy(wid);
  const { output } = await runAgent({
    workspaceId: wid,
    agent: "performance-learning",
    system: SYSTEM,
    input: `PERFORMANCE RECORDS (${records.length} Reels):\n${JSON.stringify(records)}\n\nDETERMINISTIC AGGREGATES:\n${JSON.stringify(aggregate(records))}\n\nCURRENT STRATEGY PILLARS AND TESTING PLAN:\n${strategy ? JSON.stringify({ pillars: strategy.data.pillars, testingPlan: strategy.data.testingPlan }) : "none"}\n\nPREVIOUS LEARNING (for continuity; revise if new data disagrees):\n${prev ? JSON.stringify(prev.data) : "none"}`,
    schema: LearningSchema,
    maxTokens: 6000,
    ref: jobRef ? { job: jobRef } : undefined,
  });
  const id = await saveLearning(wid, output, { reelsAnalysed: records.length });
  return { learningId: id, confidence: output.confidence };
}
