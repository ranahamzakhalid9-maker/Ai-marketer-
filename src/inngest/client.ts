import { Inngest } from "inngest";

/**
 * Background job runner. Every agent run, publish and analytics pull will be an Inngest function
 * (durable steps, retries with backoff, per-event idempotency, run history in the Inngest dashboard).
 */
export const inngest = new Inngest({ id: "ai-marketing-manager" });
