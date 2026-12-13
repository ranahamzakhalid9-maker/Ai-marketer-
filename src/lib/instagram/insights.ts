import "server-only";
import { IG_GRAPH_VERSION } from "@/lib/env";
import { IgApiError } from "./api";
import { getAccessToken, getSummary } from "./store";
import { adminDb } from "@/lib/firebase/admin";
import { reelsCol, type ReelDoc } from "@/lib/reels";
import { METRICS, dueSnapshots, type MetricName, type Metrics, type Snapshot } from "@/lib/analytics/performance";
import { fetchProfile } from "./api";

const base = () => `https://graph.instagram.com/${IG_GRAPH_VERSION}`;

async function get<T>(path: string, params: Record<string, string>): Promise<T> {
  const u = new URL(`${base()}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await fetch(u);
  const j = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number; error_subcode?: number; type?: string; fbtrace_id?: string; error_user_msg?: string } };
  if (!res.ok || j.error) throw new IgApiError(j.error?.error_user_msg ?? j.error?.message ?? `HTTP ${res.status}`, res.status, j.error?.code, j.error?.error_subcode, j.error?.type, j.error?.fbtrace_id);
  return j;
}

type InsightsResponse = { data?: { name: string; values?: { value: number }[]; total_value?: { value: number } }[] };

/**
 * Fetch Reel insights. Not every metric exists for every account or media: first try all metrics in one
 * call, and if Meta rejects the set, fall back to one call per metric and record exactly which were unavailable.
 */
export async function fetchReelMetrics(token: string, mediaId: string): Promise<{ metrics: Metrics; unavailable: string[] }> {
  const read = (j: InsightsResponse, into: Metrics) => {
    for (const d of j.data ?? []) {
      const v = d.total_value?.value ?? d.values?.[0]?.value;
      if (typeof v === "number") into[d.name as MetricName] = v;
    }
  };
  const metrics: Metrics = {};
  try {
    read(await get<InsightsResponse>(`${mediaId}/insights`, { metric: METRICS.join(","), access_token: token }), metrics);
  } catch (e) {
    if (e instanceof IgApiError && (e.isAuthExpired || e.isRetryable)) throw e;
    for (const m of METRICS) {
      try {
        read(await get<InsightsResponse>(`${mediaId}/insights`, { metric: m, access_token: token }), metrics);
      } catch (inner) {
        if (inner instanceof IgApiError && (inner.isAuthExpired || inner.isRetryable)) throw inner;
      }
    }
  }
  return { metrics, unavailable: METRICS.filter((m) => metrics[m] === undefined) };
}

/** Like/comment counts straight from the media object: a reliable fallback when insights omit them. */
async function fetchCounts(token: string, mediaId: string) {
  try {
    const j = await get<{ like_count?: number; comments_count?: number }>(mediaId, { fields: "like_count,comments_count", access_token: token });
    return { likes: j.like_count, comments: j.comments_count };
  } catch {
    return {};
  }
}

const labelsKey = (r: ReelDoc) => ((r as unknown as { insightLabels?: string[] }).insightLabels ?? []) as string[];

/** Collect every due snapshot for every published Reel of one workspace. */
export async function collectInsights(wid: string): Promise<{ captured: number; skipped: string | null }> {
  const summary = await getSummary(wid);
  if (summary.status !== "connected") return { captured: 0, skipped: `Instagram is ${summary.status}` };
  if (!summary.canReadInsights) return { captured: 0, skipped: "The insights permission (instagram_business_manage_insights) was not granted." };
  const conn = await getAccessToken(wid);
  if (!conn) return { captured: 0, skipped: "No valid Instagram token" };

  const q = await reelsCol(wid).where("status", "==", "published").orderBy("updatedAt", "desc").limit(60).get();
  let captured = 0;
  let followers: number | null = null;
  for (const d of q.docs) {
    const r = d.data() as ReelDoc;
    const publishedAt = r.publish?.publishedAt;
    const mediaId = r.publish?.mediaId;
    if (!publishedAt || !mediaId) continue;
    const have = labelsKey(r);
    const due = dueSnapshots(publishedAt, have);
    if (!due.length) continue;

    if (followers === null) followers = (await fetchProfile(conn.token).catch(() => null))?.followersCount ?? null;
    const { metrics, unavailable } = await fetchReelMetrics(conn.token, mediaId);
    const counts = await fetchCounts(conn.token, mediaId);
    if (metrics.likes === undefined && counts.likes !== undefined) metrics.likes = counts.likes;
    if (metrics.comments === undefined && counts.comments !== undefined) metrics.comments = counts.comments;

    // One fetch serves all labels that matured since the last run; store it under the most mature due label.
    const label = due[due.length - 1]!;
    const ageHours = (Date.now() - publishedAt) / 3600_000;
    const snap: Snapshot = { label, ageHours, capturedAt: Date.now(), metrics, unavailable, followers };
    await d.ref.collection("insights").doc(label).set(snap);
    await d.ref.set({ insightLabels: [...new Set([...have, ...due])], updatedAt: r.updatedAt }, { merge: true });
    captured++;
  }
  return { captured, skipped: null };
}

/** Weekly audience demographics (needs 100+ followers; failures are recorded, never faked). */
export async function collectAudience(wid: string) {
  const conn = await getAccessToken(wid);
  if (!conn) return null;
  const out: Record<string, unknown> = { capturedAt: Date.now(), breakdowns: {}, errors: [] as string[] };
  for (const breakdown of ["age", "gender", "country", "city"]) {
    try {
      const j = await get<{ data?: { total_value?: { breakdowns?: { results?: { dimension_values: string[]; value: number }[] }[] } }[] }>(`${conn.igUserId}/insights`, {
        metric: "follower_demographics",
        period: "lifetime",
        metric_type: "total_value",
        breakdown,
        access_token: conn.token,
      });
      (out.breakdowns as Record<string, unknown>)[breakdown] = j.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [];
    } catch (e) {
      (out.errors as string[]).push(`${breakdown}: ${e instanceof IgApiError ? e.display : "failed"}`);
    }
  }
  await adminDb().doc(`workspaces/${wid}/audience/latest`).set(out);
  return out;
}
