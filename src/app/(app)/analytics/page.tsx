import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { loadMeasuredReels } from "@/lib/analytics/store";
import { aggregate, type GroupStat } from "@/lib/analytics/performance";
import { latestLearning } from "@/lib/brain-store";
import { adminDb } from "@/lib/firebase/admin";
import { getSummary } from "@/lib/instagram/store";
import { Badge, Card, EmptyState, PageHeader, Stat } from "@/components/ui";
import { BarChart } from "@/components/bar-chart";
import { RunAgentButton } from "@/components/run-agent-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Analytics Center" };

const pct = (n: number | null | undefined) => (n == null ? "n/a" : `${(n * 100).toFixed(1)}%`);
const num = (n: number | null | undefined) => (n == null ? "n/a" : n.toLocaleString());
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function GroupTable({ title, rows, fmtKey = (k: string) => k.replace(/_/g, " ") }: { title: string; rows: GroupStat[]; fmtKey?: (k: string) => string }) {
  if (!rows.length) return null;
  return (
    <Card>
      <h3 className="mb-3 text-sm font-medium">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="pb-2 pr-3 font-medium">Group</th>
              <th className="pb-2 pr-3 font-medium">Reels</th>
              <th className="pb-2 pr-3 font-medium">Median reach</th>
              <th className="pb-2 pr-3 font-medium">vs typical</th>
              <th className="pb-2 pr-3 font-medium">Save rate</th>
              <th className="pb-2 font-medium">Share rate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="py-2 pr-3">{fmtKey(r.key)}</td>
                <td className="py-2 pr-3 tabular-nums">{r.n}</td>
                <td className="py-2 pr-3 tabular-nums">{num(r.medianReach)}</td>
                <td className="py-2 pr-3 tabular-nums">{r.reachVsOverall == null ? "n/a" : `${r.reachVsOverall.toFixed(2)}×`}</td>
                <td className="py-2 pr-3 tabular-nums">{pct(r.medianSaveRate)}</td>
                <td className="py-2 tabular-nums">{pct(r.medianShareRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.some((r) => r.n < 2) && <p className="mt-2 text-xs text-muted">Groups with a single Reel are anecdotes, not patterns.</p>}
    </Card>
  );
}

export default async function AnalyticsPage() {
  const { workspaceId: wid } = await requireUser();
  const [measured, learning, ig, audienceSnap] = await Promise.all([loadMeasuredReels(wid), latestLearning(wid), getSummary(wid), adminDb().doc(`workspaces/${wid}/audience/latest`).get()]);
  const withData = measured.filter((m) => m.record);
  const records = withData.map((m) => m.record!);
  const agg = aggregate(records);
  const total = (k: "reach" | "views") => records.reduce((s, r) => s + (r.metrics[k] ?? 0), 0);
  const audience = audienceSnap.data() as { capturedAt?: number; breakdowns?: Record<string, { dimension_values: string[]; value: number }[]>; errors?: string[] } | undefined;
  const unavailable = [...new Set(withData.flatMap((m) => m.snapshots.flatMap((s) => s.unavailable)))];

  return (
    <>
      <PageHeader
        title="Analytics Center"
        subtitle="Real Instagram insights for every published Reel, compared across topics, hooks, formats and timing."
        action={
          <div className="flex flex-wrap gap-3">
            <RunAgentButton agent="insights" label="Collect insights now" variant="ghost" />
            <RunAgentButton agent="learning" label="Run learning analysis" variant="ghost" />
          </div>
        }
      />

      {ig.status === "connected" && !ig.canReadInsights && (
        <p className="mb-6 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn">The insights permission was not granted. Reconnect Instagram in Settings and approve it.</p>
      )}

      {withData.length === 0 ? (
        <EmptyState title="No performance data yet" body="Insights are collected automatically at 1 hour, 24 hours, 3 days, 7 days and 14 days after each Reel is published. Nothing is estimated or simulated." />
      ) : (
        <div className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Reels measured" value={String(withData.length)} />
            <Stat label="Total reach" value={num(total("reach"))} hint="Sum of per-Reel reach (not unique accounts)" />
            <Stat label="Total views" value={num(total("views"))} />
            <Stat label="Median reach" value={num(agg.overallMedianReach)} />
          </div>

          <Card>
            <h2 className="mb-4 text-sm font-medium">Reach by Reel</h2>
            <BarChart label="Reach by Reel" rows={withData.map((m) => ({ label: m.record!.topic, value: m.record!.metrics.reach ?? 0 }))} />
          </Card>

          <Card>
            <h2 className="mb-3 text-sm font-medium">Individual Reel performance</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-muted">
                  <tr>
                    {["Reel", "Pillar", "Hook", "Length", "Reach", "Views", "Likes", "Comments", "Shares", "Saves", "Watch", "Measured"].map((h) => (
                      <th key={h} className="whitespace-nowrap pb-2 pr-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {withData.map((m) => {
                    const r = m.record!;
                    return (
                      <tr key={m.id}>
                        <td className="max-w-[16rem] truncate py-2 pr-3">
                          <Link href={`/studio/${m.id}`} className="hover:text-accent">
                            {r.topic}
                          </Link>
                        </td>
                        <td className="py-2 pr-3 text-muted">{r.pillar}</td>
                        <td className="py-2 pr-3 text-muted">{r.hookType.replace(/_/g, " ")}</td>
                        <td className="py-2 pr-3 tabular-nums">{Math.round(r.durationSec)}s</td>
                        <td className="py-2 pr-3 tabular-nums">{num(r.metrics.reach)}</td>
                        <td className="py-2 pr-3 tabular-nums">{num(r.metrics.views)}</td>
                        <td className="py-2 pr-3 tabular-nums">{num(r.metrics.likes)}</td>
                        <td className="py-2 pr-3 tabular-nums">{num(r.metrics.comments)}</td>
                        <td className="py-2 pr-3 tabular-nums">{num(r.metrics.shares)}</td>
                        <td className="py-2 pr-3 tabular-nums">{num(r.metrics.saved)}</td>
                        <td className="py-2 pr-3 tabular-nums">{pct(r.rates.watchCompletion)}</td>
                        <td className="py-2 text-muted">{r.measuredAt}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {unavailable.length > 0 && <p className="mt-3 text-xs text-muted">Not provided by Instagram for your account or media: {unavailable.join(", ")}. Shown as n/a, never estimated.</p>}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <GroupTable title="Content pillars" rows={agg.byPillar} />
            <GroupTable title="Hook types" rows={agg.byHookType} />
            <GroupTable title="Formats" rows={agg.byFormat} />
            <GroupTable title="Video length" rows={agg.byDuration} />
            <GroupTable title="Posting weekday" rows={agg.byWeekday} fmtKey={(k) => DAYS[Number(k)] ?? k} />
            <GroupTable title="Products promoted" rows={agg.byProduct} />
          </div>

          <Card>
            <h2 className="mb-3 text-sm font-medium">Best-performing topics</h2>
            <BarChart
              label="Best performing topics by reach"
              rows={[...withData]
                .sort((a, b) => (b.record!.metrics.reach ?? 0) - (a.record!.metrics.reach ?? 0))
                .slice(0, 5)
                .map((m) => ({ label: m.record!.topic, value: m.record!.metrics.reach ?? 0, note: m.record!.rates.save != null ? `${pct(m.record!.rates.save)} saves` : undefined }))}
            />
          </Card>
        </div>
      )}

      <section className="mt-8 space-y-3" aria-labelledby="learn">
        <h2 id="learn" className="text-sm font-medium text-muted">
          Why it performed that way
        </h2>
        {!learning ? (
          <p className="text-sm text-muted">No analysis yet.</p>
        ) : (
          <Card>
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm">{learning.data.summary}</p>
              <Badge tone={learning.data.confidence === "high" ? "good" : learning.data.confidence === "medium" ? "warn" : "neutral"}>{learning.data.confidence.replace("_", " ")} confidence</Badge>
            </div>
            {learning.data.guidanceForNextReels.length > 0 && (
              <>
                <h3 className="mt-5 text-sm font-medium">Applied to upcoming Reels</h3>
                <ul className="mt-2 space-y-1 text-sm text-muted">
                  {learning.data.guidanceForNextReels.map((g, i) => (
                    <li key={i}>· {g}</li>
                  ))}
                </ul>
              </>
            )}
            {learning.data.caveats.length > 0 && <p className="mt-4 text-xs text-muted">Caveats: {learning.data.caveats.join(" · ")}</p>}
          </Card>
        )}
      </section>

      <section className="mt-8 space-y-3" aria-labelledby="aud">
        <h2 id="aud" className="text-sm font-medium text-muted">
          Audience insights
        </h2>
        {!audience?.breakdowns || Object.values(audience.breakdowns).every((b) => !b.length) ? (
          <p className="text-sm text-muted">
            Not available yet. Instagram provides follower demographics only for accounts with at least 100 followers.
            {audience?.errors?.length ? ` Last attempt: ${audience.errors[0]}` : ""}
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {Object.entries(audience.breakdowns)
              .filter(([, v]) => v.length)
              .map(([k, v]) => (
                <Card key={k}>
                  <h3 className="mb-3 text-sm font-medium capitalize">Followers by {k}</h3>
                  <BarChart label={`Followers by ${k}`} rows={[...v].sort((a, b) => b.value - a.value).slice(0, 6).map((x) => ({ label: x.dimension_values.join(" "), value: x.value }))} />
                </Card>
              ))}
          </div>
        )}
      </section>
    </>
  );
}
