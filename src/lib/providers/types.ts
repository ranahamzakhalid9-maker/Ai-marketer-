/**
 * Provider contracts. Concrete adapters (fal.ai for video, ElevenLabs for voice) implement these;
 * adding Runway, Veo, Kling or another voice vendor means adding one file that implements the interface.
 * Adapters NEVER fabricate results: a clip exists only when the provider returned a downloadable URL.
 */

export interface ClipRequest {
  prompt: string;
  /** Public URL of a brand photo to animate (image-to-video). Keeps real product appearance. */
  imageUrl?: string;
  durationSec: number;
}

export type ClipStatus = { state: "pending" } | { state: "done"; url: string } | { state: "failed"; error: string };

export interface VideoProvider {
  id: string;
  /** Estimated USD per generated second, for the spend guard. Estimates are labelled as such in the UI. */
  estimatePerSecondUsd: number;
  submit(req: ClipRequest): Promise<{ requestId: string; statusUrl?: string; responseUrl?: string }>;
  poll(requestId: string, hint?: { statusUrl?: string; responseUrl?: string }): Promise<ClipStatus>;
}

export interface VoiceProvider {
  id: string;
  estimatePerCharUsd: number;
  synthesize(text: string): Promise<{ audio: Buffer; contentType: string }>;
}

export class ProviderNotConfigured extends Error {
  constructor(public readonly provider: string, public readonly missing: string[]) {
    super(`${provider} is not configured. Set: ${missing.join(", ")}`);
    this.name = "ProviderNotConfigured";
  }
}
