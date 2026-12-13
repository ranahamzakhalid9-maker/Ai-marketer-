/**
 * Instagram Reel file requirements used for pre-publish validation. Kept pure so it is unit tested.
 * Limits are deliberately conservative versus Meta's documented maximums so failures surface here,
 * with an exact reason, instead of as an opaque rejection from the Publishing API.
 */

export interface ProbeResult {
  durationSec: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  fps: number;
  sizeBytes: number;
}

export const REEL_SPEC = {
  minDurationSec: 3,
  maxDurationSec: 90,
  minWidth: 540,
  minHeight: 960,
  aspect: 9 / 16,
  aspectTolerance: 0.02,
  maxBytes: 300 * 1024 * 1024,
  codecs: ["h264", "hevc"],
  maxFps: 60,
} as const;

export function validateReelFile(p: ProbeResult): string[] {
  const errs: string[] = [];
  if (p.durationSec < REEL_SPEC.minDurationSec) errs.push(`Duration ${p.durationSec.toFixed(1)}s is below the ${REEL_SPEC.minDurationSec}s minimum.`);
  if (p.durationSec > REEL_SPEC.maxDurationSec) errs.push(`Duration ${p.durationSec.toFixed(1)}s is above the ${REEL_SPEC.maxDurationSec}s limit used by this app.`);
  if (p.width < REEL_SPEC.minWidth || p.height < REEL_SPEC.minHeight) errs.push(`Resolution ${p.width}x${p.height} is below ${REEL_SPEC.minWidth}x${REEL_SPEC.minHeight}.`);
  const aspect = p.width / p.height;
  if (Math.abs(aspect - REEL_SPEC.aspect) > REEL_SPEC.aspectTolerance) errs.push(`Aspect ratio ${aspect.toFixed(3)} is not 9:16 (0.5625).`);
  if (p.sizeBytes > REEL_SPEC.maxBytes) errs.push(`File is ${(p.sizeBytes / 1048576).toFixed(0)} MB; the limit is ${REEL_SPEC.maxBytes / 1048576} MB.`);
  if (!REEL_SPEC.codecs.includes(p.videoCodec as "h264" | "hevc")) errs.push(`Video codec ${p.videoCodec} is not H.264 or HEVC.`);
  if (p.audioCodec !== "aac") errs.push(`Audio codec ${p.audioCodec ?? "none"} must be AAC.`);
  if (p.fps > REEL_SPEC.maxFps) errs.push(`Frame rate ${p.fps} exceeds ${REEL_SPEC.maxFps} fps.`);
  return errs;
}
