import "server-only";
import { ProviderNotConfigured, type ClipRequest, type ClipStatus, type VideoProvider } from "./types";

/**
 * fal.ai queue API adapter. Works with any fal video model that accepts
 * { prompt, image_url?, duration, aspect_ratio }. The model ids are configuration, not code:
 *   FAL_VIDEO_MODEL_T2V  (text to video)   FAL_VIDEO_MODEL_I2V  (image to video)
 * Models with different input names can be supported via FAL_VIDEO_EXTRA_INPUT (JSON merged into the payload).
 */

const QUEUE = "https://queue.fal.run";

function cfg() {
  const key = process.env.FAL_KEY?.trim();
  const t2v = process.env.FAL_VIDEO_MODEL_T2V?.trim();
  const i2v = process.env.FAL_VIDEO_MODEL_I2V?.trim();
  const missing = [!key && "FAL_KEY", !t2v && "FAL_VIDEO_MODEL_T2V"].filter(Boolean) as string[];
  if (missing.length) throw new ProviderNotConfigured("fal.ai video", missing);
  let extra: Record<string, unknown> = {};
  try {
    extra = process.env.FAL_VIDEO_EXTRA_INPUT ? JSON.parse(process.env.FAL_VIDEO_EXTRA_INPUT) : {};
  } catch {
    throw new Error("FAL_VIDEO_EXTRA_INPUT is not valid JSON");
  }
  return { key: key!, t2v: t2v!, i2v: i2v || t2v!, extra };
}

const headers = (key: string) => ({ authorization: `Key ${key}`, "content-type": "application/json" });

export function falVideoConfigured(): { ok: boolean; missing: string[] } {
  const missing = [!process.env.FAL_KEY && "FAL_KEY", !process.env.FAL_VIDEO_MODEL_T2V && "FAL_VIDEO_MODEL_T2V"].filter(Boolean) as string[];
  return { ok: missing.length === 0, missing };
}

export const falVideo: VideoProvider = {
  id: "fal",
  estimatePerSecondUsd: Number(process.env.VIDEO_PRICE_PER_SEC ?? 0.1),

  async submit(req: ClipRequest) {
    const c = cfg();
    const model = req.imageUrl ? c.i2v : c.t2v;
    const body = { prompt: req.prompt, duration: String(Math.min(10, Math.max(2, Math.round(req.durationSec)))), aspect_ratio: "9:16", ...(req.imageUrl ? { image_url: req.imageUrl } : {}), ...c.extra };
    const res = await fetch(`${QUEUE}/${model}`, { method: "POST", headers: headers(c.key), body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { request_id?: string; status_url?: string; response_url?: string; detail?: unknown };
    if (!res.ok || !j.request_id) throw new Error(`fal.ai rejected the request (HTTP ${res.status}): ${JSON.stringify(j.detail ?? j).slice(0, 300)}`);
    return { requestId: j.request_id, statusUrl: j.status_url, responseUrl: j.response_url };
  },

  async poll(requestId, hint): Promise<ClipStatus> {
    const c = cfg();
    if (!hint?.statusUrl || !hint.responseUrl) return { state: "failed", error: "Missing fal.ai status URL for this request" };
    const s = await fetch(hint.statusUrl, { headers: headers(c.key) });
    const sj = (await s.json().catch(() => ({}))) as { status?: string; error?: string };
    if (!s.ok) return { state: "failed", error: `fal.ai status check failed (HTTP ${s.status})` };
    if (sj.status === "IN_QUEUE" || sj.status === "IN_PROGRESS") return { state: "pending" };
    if (sj.status !== "COMPLETED") return { state: "failed", error: `fal.ai reported status ${sj.status ?? "unknown"} for ${requestId}` };

    const r = await fetch(hint.responseUrl, { headers: headers(c.key) });
    const rj = (await r.json().catch(() => ({}))) as { video?: { url?: string }; videos?: { url?: string }[]; detail?: unknown };
    if (!r.ok) return { state: "failed", error: `fal.ai generation failed (HTTP ${r.status}): ${JSON.stringify(rj.detail ?? rj).slice(0, 300)}` };
    const url = rj.video?.url ?? rj.videos?.[0]?.url;
    // Completed without a downloadable video is a failure, never a success.
    return url ? { state: "done", url } : { state: "failed", error: "fal.ai completed but returned no video URL" };
  },
};
