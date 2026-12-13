import { NonRetriableError } from "inngest";
import { inngest } from "./client";
import { runJob, enqueue } from "@/lib/jobs";
import { writeScript } from "@/lib/ai/agents/script";
import { assemble, failProduction, finishProduction, makeVoice, pollClips, submitClips } from "@/lib/production";
import { getReel, transition, reelsCol } from "@/lib/reels";
import { assertNotPaused, getAutomationSettings } from "@/lib/usage";
import { adminDb } from "@/lib/firebase/admin";

type Ev = { workspaceId: string; reelId: string; jobId: string; auto?: boolean };

const FATAL = ["NotReadyError", "BudgetExceeded", "AutomationPaused", "AiConfigError", "EnvError", "ProviderNotConfigured"];
const classify = (e: unknown): never => {
  if (e instanceof Error && (FATAL.includes(e.name) || e.message.startsWith("Video provider is not configured"))) throw new NonRetriableError(e.message);
  throw e;
};

/**
 * Durable production pipeline: script -> quality check -> submit clips -> narration -> poll (sleeping between polls,
 * so no function is held open while the provider renders) -> assemble -> validate -> approval/schedule.
 * Every step is idempotent; a retry never re-bills a scene that was already submitted.
 */
export const produceReel = inngest.createFunction(
  {
    id: "reel-produce",
    retries: 3,
    concurrency: [{ limit: 2, key: "event.data.workspaceId" }],
    triggers: [{ event: "reel/produce.requested" }],
    onFailure: async ({ event, error }) => {
      const d = (event.data.event as { data: Ev }).data;
      await failProduction(d.workspaceId, d.reelId, error.message);
    },
  },
  async ({ event, step }) => {
    const { workspaceId: wid, reelId, jobId, auto } = event.data as Ev;

    await step.run("track", () => runJob(wid, jobId, async () => ({ started: true })));

    const reel0 = await step.run("load", async () => {
      const r = await getReel(wid, reelId);
      if (!r) throw new NonRetriableError("Reel not found");
      return { hasScript: !!r.script, status: r.status, quality: r.quality ?? null };
    });

    if (!reel0.hasScript) {
      await step.run("claim", async () => {
        if (auto) await assertNotPaused(wid);
        await transition(wid, reelId, ["idea", "needs_review"], "scripting", { error: null });
      });
      const quality = await step.run("script", () => writeScript(wid, reelId, jobId).catch(classify));
      if (!quality.pass) return { stopped: "needs_review", issues: quality.issues };
    } else {
      await step.run("claim-existing", () => transition(wid, reelId, ["idea", "needs_review", "awaiting_approval", "ready", "scheduled"], "producing", { error: null }));
    }

    await step.run("submit-clips", () => submitClips(wid, reelId, !!auto).catch(classify));
    const voice = await step.run("voice", () => makeVoice(wid, reelId, !!auto).catch(classify));

    let summary: { done: number; total: number; failed: string | null } = { done: 0, total: 1, failed: null };
    for (let i = 0; i < 60; i++) {
      await step.sleep(`wait-${i}`, "20s");
      summary = await step.run(`poll-${i}`, () => pollClips(wid, reelId));
      if (summary.failed) throw new NonRetriableError(`Video generation failed. ${summary.failed}`);
      if (summary.done === summary.total) break;
    }
    if (summary.done !== summary.total) throw new NonRetriableError(`Video generation did not finish in 20 minutes (${summary.done}/${summary.total} scenes). Try again later.`);

    const result = await step.run("assemble", () => assemble(wid, reelId));
    if (!result.ok) {
      await step.run("invalid", () => transition(wid, reelId, ["producing"], "needs_review", { error: `The finished video failed validation: ${result.errors.join(" ")}` }));
      return { stopped: "validation", errors: result.errors };
    }
    const status = await step.run("finish", () => finishProduction(wid, reelId));
    return { status, voiced: voice.voiced };
  },
);

/** Every 2 hours: move ideas into production for workspaces with autonomous generation enabled. */
export const autoProduce = inngest.createFunction(
  { id: "cron-auto-produce", triggers: [{ cron: "0 */2 * * *" }] },
  async ({ step }) => {
    const wids = await step.run("list", async () => {
      const q = await adminDb().collectionGroup("settings").where("autoGenerate", "==", true).get();
      return q.docs.filter((d) => d.id === "automation").map((d) => d.ref.parent.parent!.id);
    });
    let queued = 0;
    for (const wid of wids) {
      queued += await step.run(`produce-${wid}`, async () => {
        try {
          await assertNotPaused(wid);
          await getAutomationSettings(wid);
          const inflight = await reelsCol(wid).where("status", "in", ["scripting", "producing"]).count().get();
          const room = 2 - inflight.data().count;
          if (room <= 0) return 0;
          const ideas = await reelsCol(wid).where("status", "==", "idea").orderBy("scheduledFor", "asc").limit(room).get();
          let n = 0;
          for (const d of ideas.docs) {
            const r = await enqueue(wid, "produce", d.id, "reel/produce.requested", { reelId: d.id, auto: true }, d.id);
            if (!r.alreadyActive) n++;
          }
          return n;
        } catch (e) {
          console.warn("[cron produce] skipped", wid, e instanceof Error ? e.message : e);
          return 0;
        }
      });
    }
    return { queued };
  },
);

export const produceFunctions = [produceReel, autoProduce];
