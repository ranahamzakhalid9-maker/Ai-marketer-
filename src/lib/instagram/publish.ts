import "server-only";
import { IG_GRAPH_VERSION } from "@/lib/env";
import { IgApiError } from "./api";
import { getAccessToken, getSummary, markStatus } from "./store";
import { getReel, reelsCol, transition, updateReel, type ReelDoc } from "@/lib/reels";
import { finalCaption } from "@/lib/compliance";
import { signedRead } from "@/lib/storage";
import { getAutomationSettings } from "@/lib/usage";
import { validateReelFile } from "@/lib/video/spec";
import { localParts, nextSlots } from "@/lib/scheduler";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";

/**
 * Instagram Content Publishing for Reels:
 *   1. POST /{ig-user-id}/media         (media_type=REELS) -> container id
 *   2. GET  /{container-id}?fields=status_code   until FINISHED
 *   3. POST /{ig-user-id}/media_publish (creation_id)      -> media id
 * The container id and media id are persisted the moment they exist, so a crash or retry RESUMES
 * instead of creating a second container or publishing twice.
 */

const base = () => `https://graph.instagram.com/${IG_GRAPH_VERSION}`;

async function ig<T>(method: "GET" | "POST", url: string, params: Record<string, string>): Promise<T> {
  const u = new URL(url);
  let init: RequestInit = { method };
  if (method === "GET") for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  else init = { method, body: new URLSearchParams(params) };
  const res = await fetch(u, init);
  const text = await res.text();
  let j: unknown = null;
  try {
    j = JSON.parse(text);
  } catch {
    /* handled below */
  }
  const e = (j as { error?: { message?: string; code?: number; error_subcode?: number; type?: string; fbtrace_id?: string; error_user_msg?: string } } | null)?.error;
  if (!res.ok || e) throw new IgApiError(e?.error_user_msg ?? e?.message ?? `HTTP ${res.status}`, res.status, e?.code, e?.error_subcode, e?.type, e?.fbtrace_id);
  return j as T;
}

export class PublishBlocked extends Error {
  constructor(message: string, public readonly retryLater = false) {
    super(message);
    this.name = "PublishBlocked";
  }
}

/** Everything that must be true before we ask Instagram to publish. Throws PublishBlocked with an exact reason. */
export async function preflight(wid: string, reel: ReelDoc): Promise<{ token: string; igUserId: string }> {
  const summary = await getSummary(wid);
  if (summary.status !== "connected") throw new PublishBlocked(`Instagram is ${summary.status === "needs_reauth" ? "waiting for you to reconnect" : "not connected"}. ${summary.lastError ?? ""}`.trim());
  if (!summary.canPublish) throw new PublishBlocked("The connected Instagram account did not grant the publishing permission (instagram_business_content_publish). Reconnect and approve it.");
  if (!reel.script || !reel.assets?.videoPath) throw new PublishBlocked("This Reel has no finished video.");
  const a = reel.assets;
  const errs = validateReelFile({ durationSec: a.durationSec ?? 0, width: a.width ?? 0, height: a.height ?? 0, videoCodec: a.codec ?? "", audioCodec: "aac", fps: 30, sizeBytes: a.sizeBytes ?? 0 });
  if (errs.length) throw new PublishBlocked(`Video does not meet Instagram's requirements: ${errs.join(" ")}`);
  if (reel.quality && !reel.quality.pass) throw new PublishBlocked("This Reel has unresolved quality blockers.");
  const conn = await getAccessToken(wid);
  if (!conn) throw new PublishBlocked("No valid Instagram token is stored. Reconnect Instagram.");
  return { token: conn.token, igUserId: conn.igUserId };
}

export async function publishedToday(wid: string): Promise<number> {
  const s = await getAutomationSettings(wid);
  const today = localParts(s.timezone, new Date()).key;
  const q = await reelsCol(wid).where("status", "==", "published").orderBy("updatedAt", "desc").limit(30).get();
  return q.docs.filter((d) => {
    const at = (d.data() as ReelDoc).publish?.publishedAt;
    return at && localParts(s.timezone, new Date(at)).key === today;
  }).length;
}

/** Meta enforces its own rolling 24h publishing quota; respect it instead of hitting the error. */
export async function metaQuotaRemaining(token: string, igUserId: string): Promise<number | null> {
  try {
    const j = await ig<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>("GET", `${base()}/${igUserId}/content_publishing_limit`, { fields: "quota_usage,config", access_token: token });
    const d = j.data?.[0];
    if (d?.quota_usage === undefined || !d.config?.quota_total) return null;
    return d.config.quota_total - d.quota_usage;
  } catch {
    return null; // quota endpoint is advisory; the publish call itself still enforces it
  }
}

/** Claim + validate + create the container. Returns the container id (resuming a previous one if it exists). */
export async function createContainer(wid: string, reelId: string, opts: { ignoreDailyCap?: boolean } = {}): Promise<{ containerId: string; resumed: boolean }> {
  const reel0 = await getReel(wid, reelId);
  if (!reel0) throw new PublishBlocked("Reel not found");
  if (reel0.publish?.mediaId) return { containerId: reel0.publish.containerId ?? "", resumed: true };

  // Atomic claim: only one worker can move this Reel into "publishing".
  const claimed = await transition(wid, reelId, ["scheduled", "ready", "awaiting_approval", "failed"], "publishing", { publish: { ...(reel0.publish ?? {}), attempts: (reel0.publish?.attempts ?? 0) + 1, lastError: null }, error: null });
  const reel = (await getReel(wid, reelId))!;
  if (!claimed && reel.status !== "publishing") throw new PublishBlocked(`Reel is ${reel.status} and cannot be published.`);
  if (reel.publish?.containerId) return { containerId: reel.publish.containerId, resumed: true };

  try {
    const { token, igUserId } = await preflight(wid, reel);
    const settings = await getAutomationSettings(wid);
    if (!opts.ignoreDailyCap && (await publishedToday(wid)) >= settings.maxReelsPerDay) throw new PublishBlocked(`Daily limit of ${settings.maxReelsPerDay} Reel(s) already reached.`, true);
    const remaining = await metaQuotaRemaining(token, igUserId);
    if (remaining !== null && remaining < 1) throw new PublishBlocked("Instagram's 24-hour publishing quota is used up.", true);

    const videoUrl = await signedRead(reel.assets!.videoPath!, 6);
    const coverUrl = reel.assets!.coverPath ? await signedRead(reel.assets!.coverPath, 6) : undefined;
    const j = await ig<{ id: string }>("POST", `${base()}/${igUserId}/media`, {
      media_type: "REELS",
      video_url: videoUrl,
      caption: finalCaption(reel.script!),
      share_to_feed: "true",
      ...(coverUrl ? { cover_url: coverUrl } : {}),
      access_token: token,
    });
    await updateReel(wid, reelId, { publish: { ...reel.publish, attempts: reel.publish?.attempts ?? 1, containerId: j.id } });
    return { containerId: j.id, resumed: false };
  } catch (e) {
    await handlePublishError(wid, reelId, e);
    throw e;
  }
}

export type ContainerState = "FINISHED" | "IN_PROGRESS" | "ERROR" | "EXPIRED" | "PUBLISHED";

export async function containerStatus(wid: string, containerId: string): Promise<{ state: ContainerState; detail?: string }> {
  const conn = await getAccessToken(wid);
  if (!conn) throw new PublishBlocked("No valid Instagram token is stored.");
  const j = await ig<{ status_code: ContainerState; status?: string }>("GET", `${base()}/${containerId}`, { fields: "status_code,status", access_token: conn.token });
  return { state: j.status_code, detail: j.status };
}

export async function publishContainer(wid: string, reelId: string, containerId: string): Promise<{ mediaId: string; permalink?: string }> {
  const reel = (await getReel(wid, reelId))!;
  if (reel.publish?.mediaId) return { mediaId: reel.publish.mediaId, permalink: reel.publish.permalink };
  const conn = await getAccessToken(wid);
  if (!conn) throw new PublishBlocked("No valid Instagram token is stored.");

  let mediaId: string | undefined;
  try {
    mediaId = (await ig<{ id: string }>("POST", `${base()}/${conn.igUserId}/media_publish`, { creation_id: containerId, access_token: conn.token })).id;
  } catch (e) {
    // The request may have succeeded even though we saw an error (timeout, 5xx). Check before reporting failure.
    if (!(e instanceof IgApiError) || e.isRetryable || e.httpStatus >= 500) mediaId = await recoverPublished(conn.token, conn.igUserId, finalCaption(reel.script!));
    if (!mediaId) {
      await handlePublishError(wid, reelId, e);
      throw e;
    }
  }

  // Persist the media id IMMEDIATELY: from here on, nothing may publish this Reel again.
  await updateReel(wid, reelId, { publish: { ...reel.publish, attempts: reel.publish?.attempts ?? 1, containerId, mediaId, publishedAt: Date.now() } });
  let permalink: string | undefined;
  try {
    permalink = (await ig<{ permalink?: string }>("GET", `${base()}/${mediaId}`, { fields: "permalink", access_token: conn.token })).permalink;
  } catch {
    /* permalink is cosmetic; never fail a published Reel over it */
  }
  await updateReel(wid, reelId, { status: "published", error: null, publish: { ...reel.publish, attempts: reel.publish?.attempts ?? 1, containerId, mediaId, permalink, publishedAt: Date.now(), lastError: null } });
  await audit(wid, "reel.published", "system", { reelId, mediaId });
  return { mediaId, permalink };
}

async function recoverPublished(token: string, igUserId: string, caption: string): Promise<string | undefined> {
  try {
    const j = await ig<{ data?: { id: string; caption?: string; timestamp?: string; media_product_type?: string }[] }>("GET", `${base()}/${igUserId}/media`, { fields: "id,caption,timestamp,media_product_type", limit: "10", access_token: token });
    const cutoff = Date.now() - 15 * 60_000;
    return j.data?.find((m) => m.media_product_type === "REELS" && m.caption === caption && m.timestamp && new Date(m.timestamp).getTime() > cutoff)?.id;
  } catch {
    return undefined;
  }
}

/** Record the exact failure on the Reel. Retryable errors keep it in "publishing" for the job runner to retry. */
export async function handlePublishError(wid: string, reelId: string, e: unknown) {
  const msg = e instanceof IgApiError ? e.display : e instanceof Error ? e.message : String(e);
  if (e instanceof IgApiError && e.isAuthExpired) await markStatus(wid, "needs_reauth", msg).catch(() => undefined);
  const retryLater = e instanceof PublishBlocked && e.retryLater;
  const retryable = e instanceof IgApiError && e.isRetryable;
  const reel = await getReel(wid, reelId);
  // Daily/quota limits: push to the next free slot so the scheduler does not retry every cycle.
  const nextSlot = retryLater ? nextSlots(await getAutomationSettings(wid), 1, new Date(Date.now() + 3600_000))[0] : undefined;
  await updateReel(wid, reelId, {
    publish: { ...(reel?.publish ?? { attempts: 1 }), lastError: msg, lastResponse: e instanceof IgApiError ? { code: e.code, subcode: e.subcode, type: e.type, trace: e.traceId } : null },
    error: msg,
    ...(nextSlot ? { scheduledFor: nextSlot } : {}),
    ...(retryable ? {} : { status: retryLater ? "scheduled" : "failed" }),
  });
  await audit(wid, "reel.publish_error", "system", { reelId, message: msg.slice(0, 300), retryable });
  if (!retryable) await notify(wid, e instanceof IgApiError && e.isAuthExpired ? "needs_reauth" : "publish_failed", `Publishing a Reel failed: ${msg.slice(0, 200)}`);
}
