import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import type { Idea, ReelStatus, Script } from "@/lib/domain";

export interface ReelAssets {
  videoPath?: string;
  coverPath?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  sizeBytes?: number;
  codec?: string;
  scenes?: {
    index: number;
    provider: string;
    requestId: string;
    statusUrl?: string;
    responseUrl?: string;
    clipUrl?: string;
    clipFailed?: string;
    voicePath?: string;
  }[];
  warnings?: string[];
  producedAt?: number;
  costUsd?: number;
}

export interface QualityIssue {
  severity: "blocker" | "warning";
  problem: string;
  fix?: string;
}

export interface ReelDoc {
  status: ReelStatus;
  idea: Idea;
  script?: Script;
  quality?: { pass: boolean; issues: QualityIssue[] };
  assets?: ReelAssets;
  scheduledFor?: number;
  approvedAt?: number;
  publish?: {
    containerId?: string;
    mediaId?: string;
    permalink?: string;
    publishedAt?: number;
    attempts: number;
    lastError?: string | null;
    lastResponse?: unknown;
  };
  error?: string | null;
  /** Experiment this Reel belongs to (hook test, length test...), carried into the performance DB. */
  experiment?: string | null;
  createdAt: number;
  updatedAt: number;
}

export const reelsCol = (wid: string) => adminDb().collection(`workspaces/${wid}/reels`);

export async function createReel(wid: string, idea: Idea, scheduledFor?: number): Promise<string> {
  const now = Date.now();
  const doc: ReelDoc = { status: "idea", idea, scheduledFor, experiment: idea.experiment ?? null, createdAt: now, updatedAt: now };
  const ref = await reelsCol(wid).add(doc);
  return ref.id;
}

export async function getReel(wid: string, id: string): Promise<ReelDoc | null> {
  const s = await reelsCol(wid).doc(id).get();
  return s.exists ? (s.data() as ReelDoc) : null;
}

export async function updateReel(wid: string, id: string, patch: Record<string, unknown>) {
  await reelsCol(wid).doc(id).set({ ...patch, updatedAt: Date.now() }, { merge: true });
}

/**
 * Atomic status transition: only succeeds if the Reel is currently in one of `from`.
 * This is what makes publishing and production safe against double execution.
 */
export async function transition(wid: string, id: string, from: ReelStatus[], to: ReelStatus, patch: Record<string, unknown> = {}): Promise<boolean> {
  const ref = reelsCol(wid).doc(id);
  return adminDb().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || !from.includes((s.data() as ReelDoc).status)) return false;
    tx.set(ref, { ...patch, status: to, updatedAt: Date.now() }, { merge: true });
    return true;
  });
}

export async function listReels(wid: string, limit = 100) {
  const q = await reelsCol(wid).orderBy("createdAt", "desc").limit(limit).get();
  return q.docs.map((d) => ({ id: d.id, ...(d.data() as ReelDoc) }));
}
