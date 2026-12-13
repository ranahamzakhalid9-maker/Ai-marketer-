import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { inngest } from "@/inngest/client";

export type JobType = "research" | "strategy" | "ideas" | "script" | "produce" | "publish" | "insights" | "learning";
export type JobStatus = "queued" | "running" | "succeeded" | "failed";

export interface JobDoc {
  type: JobType;
  status: JobStatus;
  ref?: string;
  error?: string | null;
  result?: unknown;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  attempts: number;
}

const col = (wid: string) => adminDb().collection(`workspaces/${wid}/jobs`);

/**
 * Create-or-reuse a job by deterministic key (idempotency). If an active job with the same key
 * exists, the existing one is returned and nothing new is queued, so double clicks and
 * duplicate cron fires cannot start the same work twice.
 */
export async function enqueue(wid: string, type: JobType, key: string, eventName: string, data: Record<string, unknown> = {}, ref?: string) {
  const id = `${type}-${key}`;
  const docRef = col(wid).doc(id);
  const created = await adminDb().runTransaction(async (tx) => {
    const s = await tx.get(docRef);
    if (s.exists) {
      const d = s.data() as JobDoc;
      if (d.status === "queued" || d.status === "running" || d.status === "succeeded") return false;
    }
    const job: JobDoc = { type, status: "queued", ref, createdAt: Date.now(), attempts: 0 };
    tx.set(docRef, job);
    return true;
  });
  if (created) {
    try {
      await inngest.send({ name: eventName, data: { workspaceId: wid, jobId: id, ...data }, id: `${id}-${Date.now()}` });
    } catch (e) {
      await docRef.set({ status: "failed", error: `Could not reach the job runner (Inngest): ${e instanceof Error ? e.message : String(e)}`, finishedAt: Date.now() }, { merge: true });
      throw new Error("The background job runner is not reachable. Start it with `npx inngest-cli@latest dev` (local) or configure INNGEST_EVENT_KEY (production).");
    }
  }
  return { jobId: id, alreadyActive: !created };
}

/** Wrap job execution: tracks status, attempts and the exact error. Re-throws so Inngest can retry. */
export async function runJob<T>(wid: string, jobId: string, fn: () => Promise<T>): Promise<T> {
  const ref = col(wid).doc(jobId);
  await ref.set({ status: "running", startedAt: Date.now(), attempts: (((await ref.get()).data() as JobDoc | undefined)?.attempts ?? 0) + 1, error: null }, { merge: true });
  try {
    const result = await fn();
    await ref.set({ status: "succeeded", finishedAt: Date.now(), result: result === undefined ? null : JSON.parse(JSON.stringify(result)) }, { merge: true });
    return result;
  } catch (e) {
    await ref.set({ status: "failed", finishedAt: Date.now(), error: e instanceof Error ? e.message : String(e) }, { merge: true });
    throw e;
  }
}

export async function listJobs(wid: string, limit = 25) {
  const q = await col(wid).orderBy("createdAt", "desc").limit(limit).get();
  return q.docs.map((d) => ({ id: d.id, ...(d.data() as JobDoc) }));
}
