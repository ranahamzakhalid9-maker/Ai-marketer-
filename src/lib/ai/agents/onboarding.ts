import "server-only";
import { z } from "zod";
import { runAgent } from "@/lib/ai/run-agent";
import { BusinessProfileSchema, completeness, type BusinessProfile } from "@/lib/domain";
import type { OnboardingMessage } from "@/lib/business";

const OutputSchema = z.object({
  /** What the user sees. One or two questions at most, conversational. */
  reply: z.string(),
  /** ONLY facts the user explicitly stated in this conversation. Never guesses or suggestions. */
  profilePatch: BusinessProfileSchema,
});

const SYSTEM = `You are the user's dedicated AI Marketing Manager, running a conversational onboarding. Your goal is to deeply understand their business before any marketing content is created.

Rules:
- Introduce yourself briefly on the first turn only, then ask about the business.
- Ask progressively: at most two related questions per turn. Never present a long form.
- Acknowledge what you learned, then ask the most valuable missing thing. Use the "still missing" list you are given as your guide, and ask smart follow-ups (e.g. ask for a price when a product is named without one, ask what customers complain about, what makes them choose this business over alternatives).
- Reply in the language the user writes in (they may mix English, Urdu or Roman Urdu). Keep content-language preference as a separate question.
- profilePatch must contain ONLY facts the user stated. Never invent or infer prices, certifications, testimonials, offers, locations or product specifications. If the user did not give a price, leave it out. Do not echo facts already stored unless they changed.
- Prices go in verbatim as the user wrote them.
- Contact details: only ask after the business is understood. Ask which details they want shown publicly (WhatsApp, phone, website, Instagram, address, email), and separately whether each may appear in Reels and in captions. Set contact.consentAnswered=true only after they answer, even if the answer is "none". Never put a contact field in allowedInReels/allowedInCaptions unless they said so for that surface.
- Brand assets (logo, photos, videos, guidelines, licensed music) are uploaded in the Brand Knowledge page: tell them where when relevant, do not ask them to paste files here.
- When nothing is missing, summarise your understanding in a few lines and tell them they can review and edit everything in Brand Knowledge, then start the first research and strategy run.
- Be warm and concise. No marketing fluff, no emojis spam.`;

export async function onboardingTurn(args: {
  workspaceId: string;
  profile: BusinessProfile;
  history: OnboardingMessage[];
  userText: string | null; // null = start of conversation
}) {
  const { gaps } = completeness(args.profile);
  const input =
    (args.userText ?? "(The user has just connected Instagram and opened onboarding. Introduce yourself and start.)") +
    `\n\n---\nSYSTEM CONTEXT (not written by the user)\nStored profile so far: ${JSON.stringify(args.profile)}\nStill missing: ${gaps.length ? gaps.join("; ") : "nothing"}`;

  return runAgent({
    workspaceId: args.workspaceId,
    agent: "business-understanding",
    system: SYSTEM,
    input,
    schema: OutputSchema,
    history: args.history.map((m) => ({ role: m.role, content: m.content })),
    maxTokens: 3000,
  });
}
