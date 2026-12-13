import { requireUser } from "@/lib/auth/session";
import { getProfile } from "@/lib/business";
import { completeness } from "@/lib/domain";
import { latestLearning, latestResearch, latestStrategy } from "@/lib/brain-store";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { RunAgentButton } from "@/components/run-agent-button";

export const metadata = { title: "AI Marketing Brain" };
const fmt = (d: number) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function List({ items }: { items: string[] }) {
  return items.length ? (
    <ul className="space-y-1 text-sm text-muted">
      {items.map((x, i) => (
        <li key={i}>· {x}</li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted">None found.</p>
  );
}

export default async function BrainPage() {
  const { workspaceId: wid } = await requireUser();
  const [profile, research, strategy, learning] = await Promise.all([getProfile(wid), latestResearch(wid), latestStrategy(wid), latestLearning(wid)]);
  const c = completeness(profile);

  return (
    <>
      <PageHeader title="AI Marketing Brain" subtitle="What the AI understands, what it researched, the strategy it follows and what it learned from real results." />

      <div className="space-y-8">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-medium">Business understanding</h2>
              <p className="mt-1 text-sm text-muted">{c.ready ? `${profile.businessName} · ${profile.category}` : `Needs: ${c.gaps.join(", ")}`}</p>
            </div>
            <Badge tone={c.ready ? "good" : "warn"}>{c.pct}% complete</Badge>
          </div>
        </Card>

        <section aria-labelledby="strategy" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="strategy" className="text-sm font-medium text-muted">
              Marketing strategy {strategy && `· v${strategy.version} · ${fmt(strategy.createdAt)}`}
            </h2>
            <RunAgentButton agent="strategy" label={strategy ? "Re-plan strategy" : "Build strategy"} variant={strategy ? "ghost" : "primary"} />
          </div>
          {!strategy ? (
            <EmptyState title="No strategy yet" body="Run market research first for a better strategy, or build one straight from your knowledge base." />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <h3 className="text-sm font-medium">Positioning</h3>
                <p className="mt-2 text-sm text-muted">{strategy.data.positioning}</p>
                <h3 className="mt-5 text-sm font-medium">Communication style</h3>
                <p className="mt-2 text-sm text-muted">{strategy.data.communicationStyle}</p>
                <h3 className="mt-5 text-sm font-medium">Conversion strategy</h3>
                <p className="mt-2 text-sm text-muted">{strategy.data.conversionStrategy}</p>
              </Card>
              <Card>
                <h3 className="text-sm font-medium">Content pillars</h3>
                <ul className="mt-3 space-y-3">
                  {strategy.data.pillars.map((p) => (
                    <li key={p.name}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium">{p.name}</span>
                        <span className="tabular-nums text-muted">{Math.round(p.weight * 100)}%</span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2" style={{ width: `${Math.round(p.weight * 100)}%` }} />
                      </div>
                      <p className="mt-1 text-xs text-muted">{p.purpose}</p>
                    </li>
                  ))}
                </ul>
                <p className="mt-5 text-sm text-muted">
                  Frequency: <span className="text-text">{strategy.data.postingFrequency.reelsPerWeek} Reels/week</span>. {strategy.data.postingFrequency.rationale}
                </p>
              </Card>
              <Card>
                <h3 className="text-sm font-medium">Testing plan</h3>
                <ul className="mt-3 space-y-2 text-sm text-muted">
                  {strategy.data.testingPlan.map((t, i) => (
                    <li key={i}>
                      <span className="text-text">{t.variable}:</span> {t.hypothesis} <span className="text-xs">({t.variants.join(" vs ")})</span>
                    </li>
                  ))}
                </ul>
              </Card>
              <Card>
                <h3 className="text-sm font-medium">Product priorities</h3>
                <ul className="mt-3 space-y-2 text-sm text-muted">
                  {strategy.data.productPriorities.map((p) => (
                    <li key={p.product}>
                      <span className="text-text">{p.product}</span> (priority {p.priority}): {p.reason}
                    </li>
                  ))}
                </ul>
                <h3 className="mt-5 text-sm font-medium">Never use</h3>
                <List items={strategy.data.avoid} />
              </Card>
            </div>
          )}
        </section>

        <section aria-labelledby="research" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="research" className="text-sm font-medium text-muted">
              Market and competitor intelligence {research && `· ${fmt(research.createdAt)}`}
            </h2>
            <RunAgentButton agent="research" label={research ? "Refresh research" : "Run market research"} variant={research ? "ghost" : "primary"} />
          </div>
          {!research ? (
            <EmptyState title="No research yet" body="The research agent searches the public web for competitors, trends and audience questions, and reads public competitor posts through Meta's Business Discovery API where possible." />
          ) : (
            <div className="space-y-4">
              <Card>
                <p className="text-sm">{research.data.summary}</p>
                {(research.data.limitations.length > 0 || research.discoveryErrors.length > 0) && (
                  <div className="mt-4 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-warn">
                    <p className="font-medium">Limitations</p>
                    <List items={[...research.data.limitations, ...research.discoveryErrors]} />
                  </div>
                )}
              </Card>
              <div className="grid gap-4 lg:grid-cols-2">
                {research.data.competitors.map((c) => (
                  <Card key={c.name}>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-medium">{c.name}</h3>
                      {c.instagramHandle && <Badge>@{c.instagramHandle.replace("@", "")}</Badge>}
                    </div>
                    <p className="mt-2 text-sm text-muted">{c.whatTheyDo}</p>
                    <p className="mt-3 text-xs uppercase tracking-wider text-muted">Content themes</p>
                    <List items={c.contentThemes} />
                    <p className="mt-3 text-xs uppercase tracking-wider text-muted">Gaps we can use</p>
                    <List items={c.gaps} />
                    <p className="mt-3 break-all text-xs text-muted">
                      Sources:{" "}
                      {c.sources.map((s, i) => (
                        <a key={i} href={s} target="_blank" rel="noopener noreferrer" className="mr-2 text-accent hover:underline">
                          {i + 1}
                        </a>
                      ))}
                    </p>
                  </Card>
                ))}
              </div>
              <div className="grid gap-4 lg:grid-cols-3">
                <Card>
                  <h3 className="text-sm font-medium">Audience questions</h3>
                  <div className="mt-2">
                    <List items={research.data.audienceQuestions} />
                  </div>
                </Card>
                <Card>
                  <h3 className="text-sm font-medium">Underserved topics</h3>
                  <div className="mt-2">
                    <List items={research.data.underservedTopics} />
                  </div>
                </Card>
                <Card>
                  <h3 className="text-sm font-medium">Opportunities</h3>
                  <div className="mt-2">
                    <List items={research.data.opportunities.map((o) => `${o.title}: ${o.angle}`)} />
                  </div>
                </Card>
              </div>
            </div>
          )}
        </section>

        <section aria-labelledby="learning" className="space-y-3">
          <h2 id="learning" className="text-sm font-medium text-muted">
            What the AI learned from your results {learning && `· ${fmt(learning.createdAt)} · ${learning.reelsAnalysed} Reels analysed`}
          </h2>
          {!learning ? (
            <EmptyState title="Nothing learned yet" body="Learning starts after Reels have been published and their Instagram insights collected. The AI will not draw conclusions from no data." />
          ) : (
            <Card>
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm">{learning.data.summary}</p>
                <Badge tone={learning.data.confidence === "high" ? "good" : learning.data.confidence === "medium" ? "warn" : "neutral"}>{learning.data.confidence.replace("_", " ")}</Badge>
              </div>
              <div className="mt-5 grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-medium text-good">Working</h3>
                  <ul className="mt-2 space-y-2 text-sm text-muted">
                    {learning.data.winningPatterns.map((w, i) => (
                      <li key={i}>
                        <span className="text-text">{w.pattern}.</span> {w.why} <span className="text-xs">({w.evidence})</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-sm font-medium text-bad">Not working</h3>
                  <ul className="mt-2 space-y-2 text-sm text-muted">
                    {learning.data.weakPatterns.map((w, i) => (
                      <li key={i}>
                        <span className="text-text">{w.pattern}.</span> {w.why} <span className="text-xs">({w.evidence})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              {learning.data.caveats.length > 0 && (
                <p className="mt-5 text-xs text-muted">Caveats: {learning.data.caveats.join(" · ")}</p>
              )}
            </Card>
          )}
        </section>
      </div>
    </>
  );
}
