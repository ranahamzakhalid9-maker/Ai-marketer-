import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { listReels } from "@/lib/reels";
import { getAutomationSettings } from "@/lib/usage";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { ReelStatusBadge } from "@/components/reel-status";
import type { ReelStatus } from "@/lib/domain";

export const dynamic = "force-dynamic";
export const metadata = { title: "Content Calendar" };

const UPCOMING: ReelStatus[] = ["idea", "scripting", "producing", "awaiting_approval", "ready", "scheduled", "publishing"];

export default async function CalendarPage() {
  const { workspaceId: wid } = await requireUser();
  const [reels, settings] = await Promise.all([listReels(wid, 200), getAutomationSettings(wid)]);
  const tz = settings.timezone;
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: tz });
  const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZone: tz });

  const upcoming = reels.filter((r) => UPCOMING.includes(r.status)).sort((a, b) => (a.scheduledFor ?? Infinity) - (b.scheduledFor ?? Infinity));
  const published = reels.filter((r) => r.status === "published").sort((a, b) => (b.publish?.publishedAt ?? 0) - (a.publish?.publishedAt ?? 0));
  const attention = reels.filter((r) => r.status === "failed" || r.status === "needs_review");

  const groups = new Map<string, typeof upcoming>();
  for (const r of upcoming) {
    const k = r.scheduledFor ? day(r.scheduledFor) : "Unscheduled";
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }

  const Row = ({ r, at }: { r: (typeof reels)[number]; at?: number }) => (
    <li>
      <Link href={`/studio/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition hover:bg-white/[0.04]">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{r.idea.topic}</p>
          <p className="text-xs text-muted">
            {r.idea.pillar}
            {at ? ` · ${time(at)}` : ""}
          </p>
        </div>
        <ReelStatusBadge status={r.status} />
      </Link>
    </li>
  );

  return (
    <>
      <PageHeader title="Content Calendar" subtitle={`Times shown in ${tz}. Change your timezone, days and posting times in Automation Center.`} />
      <div className="space-y-8">
        {attention.length > 0 && (
          <section aria-labelledby="att">
            <h2 id="att" className="mb-3 text-sm font-medium text-bad">
              Needs attention ({attention.length})
            </h2>
            <Card>
              <ul>
                {attention.map((r) => (
                  <div key={r.id}>
                    <Row r={r} />
                    {(r.publish?.lastError || r.error) && <p className="px-3 pb-2 text-xs text-bad">{r.publish?.lastError ?? r.error}</p>}
                  </div>
                ))}
              </ul>
            </Card>
          </section>
        )}
        <section aria-labelledby="up">
          <h2 id="up" className="mb-3 text-sm font-medium text-muted">
            Upcoming
          </h2>
          {upcoming.length === 0 ? (
            <EmptyState title="Nothing scheduled" body="Generate ideas in Content Studio. Each one gets a suggested slot based on your posting preferences." />
          ) : (
            <div className="space-y-4">
              {[...groups.entries()].map(([d, rs]) => (
                <Card key={d}>
                  <h3 className="mb-1 px-3 text-xs uppercase tracking-wider text-muted">{d}</h3>
                  <ul>
                    {rs.map((r) => (
                      <Row key={r.id} r={r} at={r.scheduledFor} />
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          )}
        </section>
        <section aria-labelledby="pub">
          <h2 id="pub" className="mb-3 text-sm font-medium text-muted">
            Published
          </h2>
          {published.length === 0 ? (
            <p className="text-sm text-muted">Nothing published yet.</p>
          ) : (
            <Card>
              <ul>
                {published.map((r) => (
                  <Row key={r.id} r={r} at={r.publish?.publishedAt} />
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>
    </>
  );
}
