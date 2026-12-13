import "server-only";
import { falVideoConfigured } from "./fal";
import { elevenConfigured } from "./elevenlabs";

export interface ProviderState {
  name: string;
  ok: boolean;
  missing: string[];
  consequence: string;
}

/** Honest provider readiness for Studio and Settings. */
export function providerStatus(): ProviderState[] {
  const ai = !!process.env.ANTHROPIC_API_KEY?.trim();
  const v = falVideoConfigured();
  const e = elevenConfigured();
  const sb = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter((k) => !process.env[k]?.trim());
  return [
    { name: "File storage (Supabase)", ok: sb.length === 0, missing: sb, consequence: "Brand uploads and finished videos cannot be stored, so nothing can be published." },
    { name: "Claude API", ok: ai, missing: ai ? [] : ["ANTHROPIC_API_KEY"], consequence: "No agent can run." },
    { name: "Video generation (fal.ai)", ok: v.ok, missing: v.missing, consequence: "Scripts are written, but videos cannot be generated." },
    { name: "Voiceover (ElevenLabs)", ok: e.ok, missing: e.missing, consequence: "Reels will be captions-only, without narration." },
  ];
}
