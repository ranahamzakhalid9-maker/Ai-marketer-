import "server-only";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getReel, transition, updateReel, type ReelDoc } from "@/lib/reels";
import { getProfile } from "@/lib/business";
import { authorisedContact } from "@/lib/domain";
import { assetsCol, type AssetDoc } from "@/lib/assets";
import { assertBudget, assertNotPaused, getAutomationSettings, recordCost } from "@/lib/usage";
import { falVideo, falVideoConfigured } from "@/lib/providers/fal";
import { elevenConfigured, elevenVoice } from "@/lib/providers/elevenlabs";
import { notify } from "@/lib/notify";
import { downloadStorage, downloadUrl, generatedPath, signedRead, uploadBuffer, uploadFile } from "@/lib/storage";
import { assembleReel } from "@/lib/video/assemble";
import { probe } from "@/lib/video/ffmpeg";
import { validateReelFile } from "@/lib/video/spec";

type Scene = NonNullable<NonNullable<ReelDoc["assets"]>["scenes"]>[number];

async function guard(wid: string, auto: boolean) {
  await assertBudget(wid);
  if (auto) await assertNotPaused(wid);
}

/** Submit every scene to the video provider. Idempotent: scenes that already have a request id are skipped. */
export async function submitClips(wid: string, reelId: string, auto: boolean): Promise<number> {
  const reel = await getReel(wid, reelId);
  if (!reel?.script) throw new Error("Reel has no script");
  const cfg = falVideoConfigured();
  if (!cfg.ok) throw new Error(`Video provider is not configured. Set: ${cfg.missing.join(", ")}`);
  await guard(wid, auto);

  const existing = new Map((reel.assets?.scenes ?? []).map((s) => [s.index, s]));
  const scenes: Scene[] = [...existing.values()];
  for (const sc of reel.script.scenes) {
    if (existing.has(sc.index)) continue;
    let imageUrl: string | undefined;
    if (sc.usesBrandAsset) {
      const snap = await assetsCol(wid).doc(sc.usesBrandAsset).get();
      if (snap.exists) imageUrl = await signedRead((snap.data() as AssetDoc).path, 2);
    }
    const r = await falVideo.submit({ prompt: sc.visualPrompt, imageUrl, durationSec: sc.durationSec });
    await recordCost(wid, "video", sc.durationSec * falVideo.estimatePerSecondUsd, { reelId, scene: sc.index });
    scenes.push({ index: sc.index, provider: falVideo.id, requestId: r.requestId, statusUrl: r.statusUrl, responseUrl: r.responseUrl });
    // Persist after every submit so a crash never re-submits (and re-bills) the same scene.
    await updateReel(wid, reelId, { assets: { ...(reel.assets ?? {}), scenes } });
  }
  return scenes.length;
}

/** Narration per scene. If no voice provider is configured, the Reel is still produced (captions only) with a visible warning. */
export async function makeVoice(wid: string, reelId: string, auto: boolean): Promise<{ voiced: boolean }> {
  const reel = await getReel(wid, reelId);
  if (!reel?.script || !reel.assets?.scenes) throw new Error("Reel has no scenes");
  const cfg = elevenConfigured();
  if (!cfg.ok) {
    await updateReel(wid, reelId, { assets: { ...reel.assets, warnings: [...new Set([...(reel.assets.warnings ?? []), `No voiceover: voice provider not configured (${cfg.missing.join(", ")}). The Reel uses captions only.`])] } });
    return { voiced: false };
  }
  await guard(wid, auto);
  const scenes = reel.assets.scenes.map((s) => ({ ...s }));
  for (const s of scenes) {
    if (s.voicePath) continue;
    const line = reel.script.scenes.find((x) => x.index === s.index)?.voiceoverLine;
    if (!line) continue;
    const { audio } = await elevenVoice.synthesize(line);
    const dest = generatedPath(wid, reelId, `voice-${s.index}.mp3`);
    await uploadBuffer(audio, dest, "audio/mpeg");
    await recordCost(wid, "voice", line.length * elevenVoice.estimatePerCharUsd, { reelId, scene: s.index });
    s.voicePath = dest;
    await updateReel(wid, reelId, { assets: { ...reel.assets, scenes } });
  }
  return { voiced: true };
}

export type PollSummary = { done: number; total: number; failed: string | null };

export async function pollClips(wid: string, reelId: string): Promise<PollSummary> {
  const reel = await getReel(wid, reelId);
  const scenes = reel?.assets?.scenes?.map((s) => ({ ...s }));
  if (!reel || !scenes) throw new Error("No clips submitted");
  for (const s of scenes) {
    if (s.clipUrl || s.clipFailed) continue;
    const r = await falVideo.poll(s.requestId, { statusUrl: s.statusUrl, responseUrl: s.responseUrl });
    if (r.state === "done") s.clipUrl = r.url;
    if (r.state === "failed") s.clipFailed = r.error;
  }
  await updateReel(wid, reelId, { assets: { ...reel.assets, scenes } });
  const failed = scenes.find((s) => s.clipFailed);
  return { done: scenes.filter((s) => s.clipUrl).length, total: scenes.length, failed: failed ? `Scene ${failed.index}: ${failed.clipFailed}` : null };
}

const DEFAULT_PRIMARY = "#1F3A2E";
const firstHex = (cs?: string[]) => cs?.map((c) => c.trim()).find((c) => /^#?[0-9a-f]{6}$/i.test(c)) ?? DEFAULT_PRIMARY;

export async function assemble(wid: string, reelId: string): Promise<{ ok: boolean; errors: string[] }> {
  const reel = await getReel(wid, reelId);
  if (!reel?.script || !reel.assets?.scenes) throw new Error("Nothing to assemble");
  const profile = await getProfile(wid);
  const work = await mkdtemp(path.join(tmpdir(), `reel-${reelId}-`));
  try {
    const assets = (await assetsCol(wid).get()).docs.map((d) => ({ id: d.id, ...(d.data() as AssetDoc) }));
    const logo = assets.find((a) => a.kind === "logo");
    const music = assets.filter((a) => a.kind === "music" && a.licenseConfirmed);
    const track = music.length ? music[reelId.charCodeAt(0) % music.length] : undefined;

    const sceneInputs = [];
    for (const s of [...reel.assets.scenes].sort((a, b) => a.index - b.index)) {
      if (!s.clipUrl) throw new Error(`Scene ${s.index} has no generated clip`);
      const spec = reel.script.scenes.find((x) => x.index === s.index)!;
      const clipPath = path.join(work, `clip${s.index}.mp4`);
      await downloadUrl(s.clipUrl, clipPath);
      let voicePath: string | undefined;
      let voiceSec: number | undefined;
      if (s.voicePath) {
        voicePath = path.join(work, `voice${s.index}.mp3`);
        await downloadStorage(s.voicePath, voicePath);
        voiceSec = (await probe(voicePath)).durationSec;
      }
      sceneInputs.push({ clipPath, voicePath, voiceSec, plannedSec: spec.durationSec, subtitle: spec.voiceoverLine, onScreenText: spec.onScreenText });
    }
    let logoPath: string | undefined;
    if (logo) {
      logoPath = path.join(work, "logo");
      await downloadStorage(logo.path, logoPath);
    }
    let musicPath: string | undefined;
    if (track) {
      musicPath = path.join(work, "music");
      await downloadStorage(track.path, musicPath);
    }

    const contact = Object.values(authorisedContact(profile, "reel"));
    const out = await assembleReel({
      workdir: path.join(work, "out"),
      scenes: sceneInputs,
      brand: { primary: firstHex(profile.brand?.colors) },
      logoPath,
      musicPath,
      endCardLines: [reel.script.callToAction, ...contact],
      coverText: reel.script.coverText,
      fontsDir: path.resolve(process.cwd(), "assets/fonts"),
    });

    const errors = validateReelFile(out.probe);
    if (errors.length) return { ok: false, errors };

    const videoPath = generatedPath(wid, reelId, "final.mp4");
    const coverPath = generatedPath(wid, reelId, "cover.jpg");
    await uploadFile(out.videoPath, videoPath, "video/mp4");
    await uploadFile(out.coverPath, coverPath, "image/jpeg");
    const warnings = [...(reel.assets.warnings ?? [])];
    if (!track) warnings.push("No licensed music was added (none uploaded in Brand Knowledge).");
    await updateReel(wid, reelId, {
      assets: { ...reel.assets, videoPath, coverPath, durationSec: out.probe.durationSec, width: out.probe.width, height: out.probe.height, sizeBytes: out.probe.sizeBytes, codec: out.probe.videoCodec, producedAt: Date.now(), warnings: [...new Set(warnings)] },
    });
    return { ok: true, errors: [] };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** After a successful render: route to approval, schedule, or ready depending on the owner's settings. */
export async function finishProduction(wid: string, reelId: string) {
  const settings = await getAutomationSettings(wid);
  const reel = await getReel(wid, reelId);
  const next = settings.approvalRequired ? "awaiting_approval" : reel?.scheduledFor ? "scheduled" : "ready";
  await transition(wid, reelId, ["producing"], next);
  return next;
}

export async function failProduction(wid: string, reelId: string, message: string) {
  await transition(wid, reelId, ["producing", "scripting"], "needs_review", { error: message });
  await notify(wid, "production_failed", `A Reel could not be produced: ${message.slice(0, 200)}`);
}
