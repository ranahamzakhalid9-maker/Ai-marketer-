import { NonRetriableError } from "inngest";
import { inngest } from "./client";
import { enqueue, runJob } from "@/lib/jobs";
import { IgApiError } from "@/lib/instagram/api";
import { PublishBlocked, containerStatus, createContainer, handlePublishError, publishContainer } from "@/lib/instagram/publish";
import { getReel, reelsCol, transition } from "@/lib/reels";
import { adminDb } from "@/lib/firebase/admin";
import { assertNotPaused, getAutomationSettings } from "@/lib/usage";
import { publishedToday } from "@/lib/instagram/publish";

type Ev = { workspaceId: string; reelId: string; jobId: string; auto?: boolean; manual?: boolean };

/** Publish one Reel. Safe to run twice: claim is atomic, container/media ids are persisted, publish resumes. */
export const publishReel = inngest.createFunction(
  {
    id: "reel-publish",
    retries: 4,
    concurrency: [{ limit: 1, key: "event.data.workspaceId" }],
    triggers: [{ event: "reel/publish.requested" }],
    onFailure: async ({ event, error }) => {
      const d = (event.data.event as { data: Ev }).data;
      const r = await getReel(d.workspaceId, d.reelId);
      if (r && r.status === "publishing" && !r.publish?.mediaId) {
        await handlePublishError(d.workspaceId, d.reelId, error);
        await transition(d.workspaceId, d.reelId, ["publishing"], "failed", { error: error.message });
      }
    },
  },
  async ({ event, step }) => {
    const { workspaceId: wid, reelId, jobId, auto, manual } = event.data as Ev;
    await step.run("track", () => runJob(wid, jobId, async () => ({ started: true })));

    const container = await step.run("container", async () => {
      try {
        if (auto) await assertNotPaused(wid);
        return await createContainer(wid, reelId, { ignoreDailyCap: !!manual });
      } catch (e) {
        if (e instanceof PublishBlocked) throw new NonRetriableError(e.message);
        if (e instanceof IgApiError && !e.isRetryable) throw new NonRetriableError(e.display);
        throw e;
      }
    });

    // Instagram downloads and transcodes the video; poll with durable sleeps (no function held open).
    let state = "IN_PROGRESS";
    let detail: string | undefined;
    for (let i = 0; i < 40 && state === "IN_PROGRESS"; i++) {
      await step.sleep(`wait-${i}`, i < 3 ? "10s" : "30s");
      const s = await step.run(`status-${i}`, () => containerStatus(wid, container.containerId));
      state = s.state;
      detail = s.detail;
    }
    if (state === "ERROR" || state === "EXPIRED") throw new NonRetriableError(`Instagram could not process the video (${state}${detail ? `: ${detail}` : ""}).`);
    if (state !== "FINISHED" && state !== "PUBLISHED") throw new NonRetriableError("Instagram did not finish processing the video in time. It will be shown as failed so you can retry.");

    return step.run("publish", async () => {
      try {
        return await publishContainer(wid, reelId, container.containerId);
      } catch (e) {
        if (e instanceof IgApiError && !e.isRetryable) throw new NonRetriableError(e.display);
        throw e;
      }
    });
  },
);

/** Every 10 minutes: publish due, approved Reels for workspaces with autonomous publishing enabled. */
export const publishScheduler = inngest.createFunction(
  { id: "cron-publish-scheduler", triggers: [{ cron: "*/10 * * * *" }] },
  async ({ step }) => {
    const wids = await step.run("list", async () => {
      const q = await adminDb().collectionGroup("settings").where("autoPublish", "==", true).get();
      return q.docs.filter((d) => d.id === "automation").map((d) => d.ref.parent.parent!.id);
    });
    let queued = 0;
    for (const wid of wids) {
      queued += await step.run(`due-${wid}`, async () => {
        try {
          await assertNotPaused(wid);
          const settings = await getAutomationSettings(wid);
          const room = settings.maxReelsPerDay - (await publishedToday(wid));
          if (room <= 0) return 0;
          const due = await reelsCol(wid).where("status", "==", "scheduled").where("scheduledFor", "<=", Date.now()).orderBy("scheduledFor", "asc").limit(room).get();
          let n = 0;
          for (const d of due.docs) {
            const attempts = (d.data().publish?.attempts as number | undefined) ?? 0;
            const r = await enqueue(wid, "publish", `${d.id}-${attempts}`, "reel/publish.requested", { reelId: d.id, auto: true }, d.id);
            if (!r.alreadyActive) n++;
          }
          return n;
        } catch (e) {
          console.warn("[cron publish] skipped", wid, e instanceof Error ? e.message : e);
          return 0;
        }
      });
    }
    return { queued };
  },
);

export const publishFunctions = [publishReel, publishScheduler];
