import { NonRetriableError } from "inngest";
import { inngest } from "./client";
import { enqueue, runJob } from "@/lib/jobs";
import { collectAudience, collectInsights } from "@/lib/instagram/insights";
import { runLearning } from "@/lib/ai/agents/learning";
import { adminDb } from "@/lib/firebase/admin";
import { assertNotPaused, getAutomationSettings } from "@/lib/usage";
import { IgApiError } from "@/lib/instagram/api";

type Ev = { workspaceId: string; jobId: string };

async function workspacesWith(flag: string): Promise<string[]> {
  const q = await adminDb().collectionGroup("settings").where(flag, "==", true).get();
  return q.docs.filter((d) => d.id === "automation").map((d) => d.ref.parent.parent!.id);
}

export const insightsRun = inngest.createFunction(
  { id: "analytics-collect-insights", retries: 3, concurrency: { limit: 2, key: "event.data.workspaceId" }, triggers: [{ event: "analytics/insights.requested" }] },
  async ({ event, step }) => {
    const { workspaceId: wid, jobId } = event.data as Ev;
    return step.run("collect", () =>
      runJob(wid, jobId, () => collectInsights(wid)).catch((e) => {
        if (e instanceof IgApiError && !e.isRetryable) throw new NonRetriableError(e.display);
        throw e;
      }),
    );
  },
);

export const learningRun = inngest.createFunction(
  { id: "analytics-learning", retries: 2, concurrency: { limit: 2, key: "event.data.workspaceId" }, triggers: [{ event: "analytics/learning.requested" }] },
  async ({ event, step }) => {
    const { workspaceId: wid, jobId } = event.data as Ev;
    const result = await step.run("learn", () =>
      runJob(wid, jobId, () => runLearning(wid, jobId)).catch((e) => {
        if (e instanceof Error && ["BudgetExceeded", "AiConfigError"].includes(e.name)) throw new NonRetriableError(e.message);
        throw e;
      }),
    );
    // Close the loop: evidence-backed learning triggers a strategy re-plan when the owner enabled optimisation.
    if (result.learningId && (result.confidence === "medium" || result.confidence === "high")) {
      await step.run("optimise", async () => {
        const s = await getAutomationSettings(wid);
        if (!s.autoOptimize) return { skipped: "autoOptimize is off" };
        await assertNotPaused(wid);
        return enqueue(wid, "strategy", `after-learning-${result.learningId}`, "agent/strategy.requested");
      });
    }
    return result;
  },
);

/** Every 30 minutes: collect due insight snapshots for workspaces with analytics automation on. */
export const insightsScheduler = inngest.createFunction(
  { id: "cron-insights", triggers: [{ cron: "*/30 * * * *" }] },
  async ({ step }) => {
    const wids = await step.run("list", () => workspacesWith("autoAnalytics"));
    const bucket = Math.floor(Date.now() / (30 * 60_000));
    for (const wid of wids) await step.run(`enqueue-${wid}`, () => enqueue(wid, "insights", `auto-${bucket}`, "analytics/insights.requested").catch(() => undefined));
    return { workspaces: wids.length };
  },
);

/** Daily: run the learning analysis (it skips itself, spending nothing, when no new data exists). */
export const learningScheduler = inngest.createFunction(
  { id: "cron-learning", triggers: [{ cron: "0 6 * * *" }] },
  async ({ step }) => {
    const wids = await step.run("list", () => workspacesWith("autoAnalytics"));
    const day = new Date().toISOString().slice(0, 10);
    for (const wid of wids) {
      await step.run(`enqueue-${wid}`, async () => {
        try {
          await assertNotPaused(wid);
          await enqueue(wid, "learning", `auto-${day}`, "analytics/learning.requested");
        } catch (e) {
          console.warn("[cron learning] skipped", wid, e instanceof Error ? e.message : e);
        }
      });
    }
    return { workspaces: wids.length };
  },
);

/** Weekly audience demographics. */
export const audienceScheduler = inngest.createFunction(
  { id: "cron-audience", triggers: [{ cron: "0 7 * * 1" }] },
  async ({ step }) => {
    const wids = await step.run("list", () => workspacesWith("autoAnalytics"));
    for (const wid of wids) await step.run(`audience-${wid}`, () => collectAudience(wid).catch((e) => console.warn("[audience]", wid, e instanceof Error ? e.message : e)));
    return { workspaces: wids.length };
  },
);

export const analyticsFunctions = [insightsRun, learningRun, insightsScheduler, learningScheduler, audienceScheduler];
