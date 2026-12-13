import "server-only";
import { ProviderNotConfigured, type VoiceProvider } from "./types";

export function elevenConfigured(): { ok: boolean; missing: string[] } {
  const missing = [!process.env.ELEVENLABS_API_KEY && "ELEVENLABS_API_KEY", !process.env.ELEVENLABS_VOICE_ID && "ELEVENLABS_VOICE_ID"].filter(Boolean) as string[];
  return { ok: missing.length === 0, missing };
}

export const elevenVoice: VoiceProvider = {
  id: "elevenlabs",
  estimatePerCharUsd: Number(process.env.VOICE_PRICE_PER_CHAR ?? 0.0002),
  async synthesize(text) {
    const { ok, missing } = elevenConfigured();
    if (!ok) throw new ProviderNotConfigured("ElevenLabs", missing);
    const voice = process.env.ELEVENLABS_VOICE_ID!;
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({ text, model_id: process.env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2" }),
    });
    if (!res.ok) throw new Error(`ElevenLabs rejected the request (HTTP ${res.status}): ${(await res.text()).slice(0, 300)}`);
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length < 1000) throw new Error("ElevenLabs returned an empty audio file");
    return { audio, contentType: "audio/mpeg" };
  },
};
