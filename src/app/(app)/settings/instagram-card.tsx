"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { RefreshCw } from "lucide-react";
import { Badge, Card, buttonClass } from "@/components/ui";
import type { InstagramSummary } from "@/lib/types";

const STATUS: Record<InstagramSummary["status"], { label: string; tone: "good" | "warn" | "bad" | "neutral" }> = {
  connected: { label: "Connected", tone: "good" },
  needs_reauth: { label: "Reconnect required", tone: "warn" },
  error: { label: "Error", tone: "bad" },
  disconnected: { label: "Not connected", tone: "neutral" },
};

const fmt = (d: number | null) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");

export function InstagramCard({ summary, configError }: { summary: InstagramSummary; configError: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<null | "disconnect" | "refresh">(null);
  const [msg, setMsg] = useState<string | null>(null);
  const s = STATUS[summary.status];
  const hasConnection = summary.status !== "disconnected";

  async function call(kind: "disconnect" | "refresh") {
    if (kind === "disconnect" && !confirm("Disconnect Instagram? Automatic publishing will stop until you reconnect.")) return;
    setBusy(kind);
    setMsg(null);
    try {
      const res = await fetch(`/api/instagram/${kind}`, { method: "POST" });
      const j = (await res.json().catch(() => ({}))) as { error?: string; result?: string; reason?: string };
      if (!res.ok) setMsg(j.error ?? "Request failed");
      else if (kind === "refresh") setMsg(j.result === "refreshed" ? "Token refreshed." : (j.reason ?? j.result ?? "Nothing to do."));
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          {summary.profilePictureUrl ? (
            <Image src={summary.profilePictureUrl} alt="" width={56} height={56} unoptimized className="size-14 rounded-full ring-1 ring-white/10" />
          ) : (
            <div className="size-14 rounded-full bg-white/5 ring-1 ring-white/10" aria-hidden />
          )}
          <div>
            <h2 className="text-base font-medium">{summary.username ? `@${summary.username}` : "Instagram"}</h2>
            <p className="text-sm text-muted">{summary.name ?? "Connect a Professional account to publish Reels"}</p>
          </div>
        </div>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>

      {summary.lastError && (
        <p role="alert" className="mt-4 rounded-xl border border-warn/30 bg-warn/10 px-3.5 py-2.5 text-sm text-warn">
          {summary.lastError}
        </p>
      )}
      {configError && (
        <p role="alert" className="mt-4 rounded-xl border border-bad/30 bg-bad/10 px-3.5 py-2.5 text-sm text-bad">
          {configError}
        </p>
      )}

      {summary.status === "connected" && (
        <dl className="mt-5 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <Row k="Account type" v={summary.accountType?.replace("_", " ").toLowerCase() ?? "—"} />
          <Row k="Followers" v={summary.followersCount?.toLocaleString() ?? "—"} />
          <Row k="Can publish Reels" v={summary.canPublish ? "Yes" : "No: permission missing"} />
          <Row k="Can read insights" v={summary.canReadInsights ? "Yes" : "No: permission missing"} />
          <Row k="Connected" v={fmt(summary.connectedAt)} />
          <Row k="Token expires" v={fmt(summary.tokenExpiresAt)} />
          <Row k="Last refreshed" v={fmt(summary.lastRefreshedAt)} />
          <Row k="Granted permissions" v={summary.grantedScopes.map((x) => x.replace("instagram_business_", "")).join(", ") || "—"} />
        </dl>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        {summary.status === "connected" ? (
          <>
            <button onClick={() => call("refresh")} disabled={busy !== null} className={buttonClass("ghost")}>
              <RefreshCw className={`size-4 ${busy === "refresh" ? "animate-spin" : ""}`} aria-hidden /> Refresh token
            </button>
            <a href="/api/instagram/connect" className={buttonClass("ghost")}>
              Reconnect
            </a>
            <button onClick={() => call("disconnect")} disabled={busy !== null} className={buttonClass("danger")}>
              Disconnect
            </button>
          </>
        ) : (
          <>
            <a href="/api/instagram/connect" aria-disabled={!!configError} className={buttonClass("primary")}>
              {hasConnection ? "Reconnect Instagram" : "Connect Instagram"}
            </a>
            {hasConnection && (
              <button onClick={() => call("disconnect")} disabled={busy !== null} className={buttonClass("danger")}>
                Remove connection
              </button>
            )}
          </>
        )}
      </div>
      {msg && (
        <p role="status" className="mt-3 text-sm text-muted">
          {msg}
        </p>
      )}
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-muted">{k}</dt>
      <dd className="mt-0.5">{v}</dd>
    </div>
  );
}
