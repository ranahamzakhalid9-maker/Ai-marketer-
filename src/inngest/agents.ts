import { inngest } from "./client";
import { runJob, enqueue } from "@/lib/jobs";
import { runResearch } from "@/lib/ai/agents/research";
import { runStrategy } from "@/lib/ai/agents/strategy";
import { generateIdeas } from "@/lib/ai/agents/ideas";
import { assertNotPaused, getAutomationSettings } from "@/lib/usage";
import { adminDb } from "@/lib/firebase/admin";
import { reelsCol } from "@/lib/reels";
import { NotReadyError } from "@/lib/brain-store";
import { NonRetriableError } from "inngest";

type Ev = { workspaceId: string; jobId: string; count?: number };

/** Configuration problems (not ready, budget, paused) will not fix themselves on retry. */
const nonRetriable = (e: unknown): never => {
  const name = e instanceof Error ? e.name : "";
  if (["NotReadyError", "BudgetExceeded", "AutomationPaused", "AiConfigError", "EnvError"].includes(name)) throw new NonRetriableError(e instanceof Error ? e.message : String(e));
  throw e;
};

export const researchRun = inngest.createFunction(
  { id: "agent-research", retries: 2, concurrency: { limit: 3, key: "event.data.workspaceId" }, triggers: [{ event: "agent/research.requested" }] },
  async ({ event, step }) => {
    const { workspaceId, jobId } = event.data as Ev;
    const result = await step.run("research", () => runJob(workspaceId, jobId, () => runResearch(workspaceId, jobId)).catch(nonRetriable));
    // Scheduled research is always followed by a strategy refresh so new findings actually change decisions.
    if (jobId.startsWith("research-auto-")) {
      await step.run("chain-strategy", () => enqueue(workspaceId, "strategy", jobId.replace("research-", ""), "agent/strategy.requested"));
    }
    return result;
  },
);

export const strategyRun = inngest.createFunction(
  { id: "agent-strategy", retries: 2, concurrency: { limit: 3, key: "event.data.workspaceId" }, triggers: [{ event: "agent/strategy.requested" }] },
  async ({ event, step }) => {
    const { workspaceId, jobId } = event.data as Ev;
    return step.run("strategy", () => runJob(workspaceId, jobId, () => runStrategy(workspaceId, jobId)).catch(nonRetriable));
  },
);

export const ideasRun = inngest.createFunction(
  { id: "agent-ideas", retries: 2, concurrency: { limit: 3, key: "event.data.workspaceId" }, triggers: [{ event: "agent/ideas.requested" }] },
  async ({ event, step }) => {
    const { workspaceId, jobId, count } = event.data as Ev;
    return step.run("ideas", () => runJob(workspaceId, jobId, () => generateIdeas(workspaceId, count ?? 5, jobId)).catch(nonRetriable));
  },
);

async function workspacesWith(flag: "autoResearch" | "autoGenerate"): Promise<string[]> {
  const q = await adminDb().collectionGroup("settings").where(flag, "==", true).get();
  return q.docs.filter((d) => d.id === "automation").map((d) => d.ref.parent.parent!.id);
}

/** Weekly: refresh research, then strategy (strategy also folds in the latest learning report). */
export const weeklyResearchAndStrategy = inngest.createFunction(
  { id: "cron-weekly-research-strategy", triggers: [{ cron: "0 4 * * 1" }] },
  async ({ step }) => {
    const ids = await step.run("list", () => workspacesWith("autoResearch"));
    const week = new Date().toISOString().slice(0, 10);
    for (const wid of ids) {
      await step.run(`enqueue-${wid}`, async () => {
        try {
          await assertNotPaused(wid);
          await enqueue(wid, "research", `auto-${week}`, "agent/research.requested");
        } catch (e) {
          console.warn("[cron research] skipped", wid, e instanceof Error ? e.message : e);
        }
      });
    }
    return { workspaces: ids.length };
  },
);

/** Daily: keep `bufferTarget` unpublished Reels in the pipeline for workspaces that enabled auto-generation. */
export const dailyTopUp = inngest.createFunction(
  { id: "cron-daily-idea-topup", triggers: [{ cron: "0 5 * * *" }] },
  async ({ step }) => {
    const ids = await step.run("list", () => workspacesWith("autoGenerate"));
    const day = new Date().toISOString().slice(0, 10);
    for (const wid of ids) {
      await step.run(`topup-${wid}`, async () => {
        try {
          await assertNotPaused(wid);
          const settings = await getAutomationSettings(wid);
          const pipeline = await reelsCol(wid).where("status", "in", ["idea", "scripting", "producing", "needs_review", "awaiting_approval", "ready", "scheduled"]).count().get();
          const missing = settings.bufferTarget - pipeline.data().count;
          if (missing > 0) await enqueue(wid, "ideas", `auto-${day}`, "agent/ideas.requested", { count: Math.min(missing, 7) });
        } catch (e) {
          if (!(e instanceof NotReadyError)) console.warn("[cron topup] skipped", wid, e instanceof Error ? e.message : e);
        }
      });
    }
    return { workspaces: ids.length };
  },
);

export const agentFunctions = [researchRun, strategyRun, ideasRun, weeklyResearchAndStrategy, dailyTopUp];
