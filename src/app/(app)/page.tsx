import Link from "next/link";
import Image from "next/image";
import { adminDb } from "@/lib/firebase/admin";
import { requireUser } from "@/lib/auth/session";
import { getSummary } from "@/lib/instagram/store";
import { Badge, Card, EmptyState, PageHeader, Stat, buttonClass } from "@/components/ui";
import type { AuditLog } from "@/lib/types";
import { listReels } from "@/lib/reels";
import { loadMeasuredReels } from "@/lib/analytics/store";
import { BarChart } from "@/components/bar-chart";
import { completeness } from "@/lib/domain";
import { getProfile } from "@/lib/business";

export const metadata = { title: "Overview" };

const fmt = (d: number) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default async function Overview() {
  const user = await requireUser();
  const [ig, logsSnap, reels, measured, profile] = await Promise.all([
    getSummary(user.workspaceId),
    adminDb().collection(`workspaces/${user.workspaceId}/auditLogs`).orderBy("at", "desc").limit(8).get(),
    listReels(user.workspaceId, 200),
    loadMeasuredReels(user.workspaceId),
    getProfile(user.workspaceId),
  ]);
  const understanding = completeness(profile);
  const records = measured.filter((m) => m.record).map((m) => m.record!);
  const sum = (k: "reach" | "views") => records.reduce((t, r) => t + (r.metrics[k] ?? 0), 0);
  const published = reels.filter((r) => r.status === "published").length;
  const upcoming = reels.filter((r) => ["scheduled", "ready", "awaiting_approval"].includes(r.status)).length;
  const earliestFollowers = records.map((r) => r.followersAtPost).filter((x): x is number => x != null).at(-1);
  const followerChange = ig.followersCount != null && earliestFollowers != null ? ig.followersCount - earliestFollowers : null;
  const logs = logsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as AuditLog) }));
  const connected = ig.status === "connected";

  return (
    <>
      <PageHeader title="Overview" subtitle="Live status of your marketing department. Numbers appear once Instagram is connected and Reels are published." />

      <Card className="mb-6">
        {connected ? (
          <div className="flex flex-wrap items-center gap-4">
            {ig.profilePictureUrl ? (
              <Image src={ig.profilePictureUrl} alt="" width={56} height={56} unoptimized className="size-14 rounded-full ring-1 ring-white/10" />
            ) : (
              <div className="size-14 rounded-full bg-gradient-to-br from-accent to-accent-2" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-medium">@{ig.username}</p>
              <p className="text-sm text-muted">
                {ig.name ?? "Instagram"} · {ig.accountType?.replace("_", " ").toLowerCase()} account
                {ig.followersCount !== null && ` · ${ig.followersCount.toLocaleString()} followers`}
              </p>
            </div>
            <Badge tone={ig.missingScopes.length ? "warn" : "good"}>{ig.missingScopes.length ? "Connected, permissions missing" : "Connected"}</Badge>
          </div>
        ) : (
          <EmptyState
            title={ig.status === "needs_reauth" ? "Instagram needs to be reconnected" : "Connect your Instagram account"}
            body={ig.lastError ?? "Connect an Instagram Business or Creator account to let the AI start learning your business."}
          >
            <Link href="/settings" className={buttonClass()}>
              Go to connection settings
            </Link>
          </EmptyState>
        )}
      </Card>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total reach" value={records.length ? sum("reach").toLocaleString() : "—"} hint={records.length ? `Across ${records.length} measured Reels` : "Appears once insights are collected"} />
        <Stat label="Total views" value={records.length ? sum("views").toLocaleString() : "—"} hint={records.length ? "Views as reported by Instagram" : "Appears once insights are collected"} />
        <Stat label="Published Reels" value={String(published)} hint="Published through this app" />
        <Stat label="Upcoming Reels" value={String(upcoming)} hint="Scheduled, ready or awaiting approval" />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-sm font-medium">Engagement by Reel</h2>
          {records.some((r) => r.rates.engagement != null) ? (
            <BarChart label="Engagement rate by Reel" format={(n) => `${(n * 100).toFixed(1)}%`} rows={records.filter((r) => r.rates.engagement != null).slice(0, 8).map((r) => ({ label: r.topic, value: r.rates.engagement! }))} />
          ) : (
            <p className="text-sm text-muted">No engagement data yet.</p>
          )}
        </Card>
        <Card>
          <h2 className="mb-4 text-sm font-medium">Business growth</h2>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Followers</dt><dd className="tabular-nums">{ig.followersCount?.toLocaleString() ?? "n/a"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Change since first measured Reel</dt><dd className="tabular-nums">{followerChange == null ? "n/a" : `${followerChange >= 0 ? "+" : ""}${followerChange}`}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Business understanding</dt><dd className="tabular-nums">{understanding.pct}%</dd></div>
          </dl>
          <p className="mt-3 text-xs text-muted">Follower change is a correlation with your posting, not proof that a Reel caused it.</p>
        </Card>
      </div>

      <Card>
        <h2 className="mb-4 text-sm font-medium">AI and system activity</h2>
        {logs.length === 0 ? (
          <p className="text-sm text-muted">No activity yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {logs.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <span className="font-mono text-[13px]">{l.action}</span>
                <span className="shrink-0 text-xs text-muted">
                  {l.actor} · {fmt(l.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
