import "server-only";
import { z } from "zod";
import { runAgent } from "@/lib/ai/run-agent";
import { IdeaSchema } from "@/lib/domain";
import { latestLearning, latestResearch, latestStrategy, requireReadyProfile } from "@/lib/brain-store";
import { createReel, listReels } from "@/lib/reels";
import { getAutomationSettings } from "@/lib/usage";
import { nextSlots } from "@/lib/scheduler";

const Out = z.object({ ideas: z.array(IdeaSchema).min(1).max(14) });

const SYSTEM = `You are the Content Idea agent for an Instagram Reels marketing department.

Generate ORIGINAL Reel concepts that serve the strategy and are strictly grounded in the business knowledge base.

Rules:
- Every idea maps to a strategy pillar and a stated objective. Use the pillar weights to decide how many ideas each pillar gets.
- Only use products, facts and offers present in the knowledge base. Never invent prices, discounts, certifications, testimonials or product specs. "statistic_from_source" hooks are only allowed if the research report contains that statistic with a source.
- If the LEARNING REPORT has winning patterns, understand WHY they worked (its "why" fields) and create fresh concepts using those underlying qualities. NEVER repeat or lightly reword a previous Reel's topic, hook or angle. Check the RECENT REELS list and avoid anything similar.
- Follow the learning report's experimentsToRun and the strategy's testingPlan: when an idea tests something, fill "experiment" with the variable and variant (e.g. "hook: myth_busting vs question"). Test ONE variable per idea.
- Vary hookType and format across the batch.
- Respect the owner's avoid list and content categories to avoid.
- "whyNow" must be a real reason (a trend or question from the research, a product priority, a gap), not filler.`;

export async function generateIdeas(wid: string, count: number, jobRef?: string) {
  const profile = await requireReadyProfile(wid);
  const [strategy, research, learning, settings, recent] = await Promise.all([latestStrategy(wid), latestResearch(wid), latestLearning(wid), getAutomationSettings(wid), listReels(wid, 60)]);
  if (!strategy) throw new Error("No marketing strategy exists yet. Run the strategy agent first.");

  const { output } = await runAgent({
    workspaceId: wid,
    agent: "content-ideas",
    system: SYSTEM,
    input: `Generate exactly ${count} Reel ideas.\n\nKNOWLEDGE BASE:\n${JSON.stringify(profile)}\n\nSTRATEGY:\n${JSON.stringify(strategy.data)}\n\nRESEARCH OPPORTUNITIES:\n${JSON.stringify(research?.data.opportunities ?? [])}\nAUDIENCE QUESTIONS:\n${JSON.stringify(research?.data.audienceQuestions ?? [])}\n\nLEARNING REPORT:\n${learning ? JSON.stringify(learning.data) : "None yet."}\n\nCATEGORIES TO AVOID: ${JSON.stringify(settings.avoidCategories)}\n\nRECENT REELS (do not repeat):\n${JSON.stringify(recent.map((r) => ({ topic: r.idea.topic, hook: r.idea.hookType, format: r.idea.format, angle: r.idea.angle })))}`,
    schema: Out,
    maxTokens: 8000,
    ref: jobRef ? { job: jobRef } : undefined,
  });

  const occupied = recent.filter((r) => r.scheduledFor && !["failed", "rejected"].includes(r.status)).map((r) => r.scheduledFor!);
  const slots = nextSlots(settings, output.ideas.length, new Date(Date.now() + 3600_000), occupied);
  const ids: string[] = [];
  for (const [i, idea] of output.ideas.entries()) ids.push(await createReel(wid, idea, slots[i]));
  return { created: ids.length, reelIds: ids };
}
