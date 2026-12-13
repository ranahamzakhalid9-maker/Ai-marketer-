import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { adminDb } from "@/lib/firebase/admin";

/**
 * Failure notifications via an owner-provided webhook (Slack, Discord, Teams-compatible JSON, Zapier, n8n...).
 * The URL is user input, so it is restricted to public HTTPS hosts (SSRF protection).
 */

const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^0\./, /^::1$/, /^fc/i, /^fd/i, /^fe80/i];
const isPrivate = (ip: string) => PRIVATE.some((r) => r.test(ip));

export async function validateWebhookUrl(raw: string): Promise<string | null> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "That is not a valid URL.";
  }
  if (u.protocol !== "https:") return "The webhook must use https.";
  if (u.hostname === "localhost" || u.hostname.endsWith(".internal") || u.hostname.endsWith(".local")) return "Private hosts are not allowed.";
  const addrs = isIP(u.hostname) ? [{ address: u.hostname }] : await lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) return "That host could not be resolved.";
  if (addrs.some((a) => isPrivate(a.address))) return "Private network addresses are not allowed.";
  return null;
}

export type NotifyEvent = "publish_failed" | "production_failed" | "needs_reauth" | "budget_reached";

export async function notify(wid: string, event: NotifyEvent, text: string): Promise<void> {
  try {
    const snap = await adminDb().doc(`workspaces/${wid}/settings/notifications`).get();
    const cfg = snap.data() as { webhookUrl?: string; events?: NotifyEvent[] } | undefined;
    if (!cfg?.webhookUrl || (cfg.events && !cfg.events.includes(event))) return;
    if (await validateWebhookUrl(cfg.webhookUrl)) return; // re-validated at send time (DNS can change)
    await fetch(cfg.webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `AI Marketing Manager: ${text}`, content: `AI Marketing Manager: ${text}`, event }),
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
  } catch (e) {
    console.warn("[notify] failed", event, e instanceof Error ? e.message : e);
  }
}
