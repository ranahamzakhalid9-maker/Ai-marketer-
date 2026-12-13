import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { listReels } from "@/lib/reels";
import { latestStrategy } from "@/lib/brain-store";
import { EmptyState, PageHeader, Card } from "@/components/ui";
import { ReelStatusBadge } from "@/components/reel-status";
import { RunAgentButton } from "@/components/run-agent-button";
import { providerStatus } from "@/lib/providers/status";

export const metadata = { title: "Content Studio" };
const fmt = (d: number) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default async function StudioPage() {
  const { workspaceId: wid } = await requireUser();
  const [reels, strategy] = await Promise.all([listReels(wid, 60), latestStrategy(wid)]);
  const providers = providerStatus();

  return (
    <>
      <PageHeader
        title="Content Studio"
        subtitle="Ideas, scripts, generated videos, captions and covers. Nothing is shown here unless a real provider produced it."
        action={strategy ? <RunAgentButton agent="ideas" count={5} label="Generate 5 ideas" /> : undefined}
      />
      {!strategy && <EmptyState title="Build a strategy first" body="The idea agent follows your marketing strategy. Create it in the AI Marketing Brain." />}
      {providers.filter((p) => !p.ok).map((p) => (
        <p key={p.name} className="mb-4 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn">
          {p.name} is not configured ({p.missing.join(", ")}). {p.consequence}
        </p>
      ))}
      {strategy && reels.length === 0 && <EmptyState title="No Reels yet" body="Generate ideas to fill the content calendar. Each idea can then be scripted, produced, reviewed and published." />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {reels.map((r) => (
          <Link key={r.id} href={`/studio/${r.id}`} className="group">
            <Card className="h-full transition group-hover:border-accent/50">
              <div className="flex items-start justify-between gap-3">
                <ReelStatusBadge status={r.status} />
                <span className="text-xs text-muted">{r.idea.pillar}</span>
              </div>
              <h3 className="mt-3 font-medium leading-snug">{r.idea.topic}</h3>
              <p className="mt-1 line-clamp-2 text-sm text-muted">{r.idea.angle}</p>
              <p className="mt-4 text-xs text-muted">
                {r.idea.hookType.replace(/_/g, " ")} · {r.idea.format.replace(/_/g, " ")}
                {r.scheduledFor ? ` · ${fmt(r.scheduledFor)}` : ""}
              </p>
              {r.error && <p className="mt-2 line-clamp-2 text-xs text-bad">{r.error}</p>}
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
