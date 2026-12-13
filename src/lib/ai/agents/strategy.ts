import "server-only";
import { runAgent } from "@/lib/ai/run-agent";
import { StrategySchema } from "@/lib/domain";
import { latestLearning, latestResearch, requireReadyProfile, saveStrategy } from "@/lib/brain-store";

const SYSTEM = `You are the Marketing Strategy agent (and, on later runs, the Strategy Optimization agent) for an Instagram Reels marketing department.

Produce a complete, personalised strategy grounded ONLY in: the business knowledge base, the research report, and (when present) the learning report from real Reel performance.

Rules:
- Pillar weights must sum to about 1 and reflect the business objectives. Products named in productPriorities must exist in the knowledge base.
- When a learning report exists with confidence of medium or high, adjust pillars, formats and testing plan to follow its evidence. With "insufficient_data" or "low" confidence, keep exploring: do not abandon pillars on thin evidence.
- Always include a testing plan (hooks, video length, storytelling approach, pillars) so every few Reels is an experiment.
- Posting frequency must be realistic for an automated, one-account setup.
- "avoid" lists claims and topics that must not be used: always include fake testimonials, invented discounts, unverifiable health or certification claims, plus the owner's own "never say" list.
- Never promise results. Describe expected outcomes as hypotheses.`;

export async function runStrategy(wid: string, jobRef?: string) {
  const profile = await requireReadyProfile(wid);
  const [research, learning] = await Promise.all([latestResearch(wid), latestLearning(wid)]);
  const { output } = await runAgent({
    workspaceId: wid,
    agent: "marketing-strategy",
    system: SYSTEM,
    input: `BUSINESS KNOWLEDGE BASE:\n${JSON.stringify(profile)}\n\nRESEARCH REPORT:\n${research ? JSON.stringify(research.data) : "None yet. Rely on the knowledge base and say so in the strategy where relevant."}\n\nLEARNING REPORT:\n${learning ? JSON.stringify(learning.data) : "None yet (no published Reels measured)."}`,
    schema: StrategySchema,
    maxTokens: 8000,
    ref: jobRef ? { job: jobRef } : undefined,
  });
  const saved = await saveStrategy(wid, output, { researchId: research?.id ?? null, learningId: learning?.id ?? null });
  return { strategyId: saved.id, version: saved.version };
}
