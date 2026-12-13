"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, buttonClass } from "@/components/ui";

const EVENTS = [
  ["publish_failed", "A Reel fails to publish"],
  ["production_failed", "A Reel cannot be produced"],
  ["needs_reauth", "Instagram must be reconnected"],
  ["budget_reached", "Spending limit reached"],
] as const;
type Ev = (typeof EVENTS)[number][0];

async function post(body: object) {
  const res = await fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json()) as { error?: string };
  if (!res.ok) throw new Error(j.error ?? "Request failed");
}

export function NotificationsCard({ initialUrl, initialEvents }: { initialUrl: string; initialEvents: Ev[] }) {
  const [url, setUrl] = useState(initialUrl);
  const [events, setEvents] = useState<Ev[]>(initialEvents);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <p className="text-sm text-muted">Get a message in Slack, Discord, or any tool that accepts a webhook (Zapier, n8n, Make) when something needs you.</p>
      <label className="block text-sm">
        <span className="text-muted">Webhook URL (https)</span>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.slack.com/services/…" className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent" />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        {EVENTS.map(([id, label]) => (
          <label key={id} className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={events.includes(id)} onChange={(e) => setEvents(e.target.checked ? [...events, id] : events.filter((x) => x !== id))} className="size-4 accent-[var(--color-accent)]" />
            {label}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <button disabled={busy} onClick={() => run(() => post({ action: "save_notifications", webhookUrl: url.trim(), events }), "Saved.")} className={buttonClass()}>
          Save
        </button>
        <button disabled={busy || !url} onClick={() => run(() => post({ action: "test_notification" }), "Test sent. Check your channel.")} className={buttonClass("ghost")}>
          Send test
        </button>
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-good" : "text-sm text-bad"}>
          {msg.text}
        </p>
      )}
    </Card>
  );
}

export function SecurityCard() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Card className="space-y-3">
      <p className="text-sm text-muted">Instagram tokens are encrypted at rest and never reach the browser. If you lose a device, end every session.</p>
      <button
        disabled={busy}
        className={buttonClass("danger")}
        onClick={async () => {
          if (!confirm("Sign out on every device, including this one?")) return;
          setBusy(true);
          try {
            await post({ action: "revoke_sessions" });
            await fetch("/api/auth/session", { method: "DELETE" });
            router.replace("/login");
            router.refresh();
          } catch (e) {
            setMsg(e instanceof Error ? e.message : "Failed");
            setBusy(false);
          }
        }}
      >
        Sign out of all devices
      </button>
      {msg && (
        <p role="alert" className="text-sm text-bad">
          {msg}
        </p>
      )}
    </Card>
  );
}
