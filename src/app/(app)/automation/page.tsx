import { requireUser } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { getAutomationSettings, getMonthlySpend, monthKey } from "@/lib/usage";
import { listJobs } from "@/lib/jobs";
import { providerStatus } from "@/lib/providers/status";
import { missingVars } from "@/lib/env";
import { Badge, Card, PageHeader } from "@/components/ui";
import { AutomationForm } from "./form";
import { PauseButton } from "./pause";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automation Center" };
const fmt = (d?: number) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");

export default async function AutomationPage() {
  const { workspaceId: wid } = await requireUser();
  const [settings, ws, spend, jobs, settingsDoc, runs] = await Promise.all([
    getAutomationSettings(wid),
    adminDb().doc(`workspaces/${wid}`).get(),
    getMonthlySpend(wid),
    listJobs(wid, 20),
    adminDb().doc(`workspaces/${wid}/settings/automation`).get(),
    adminDb().collection(`workspaces/${wid}/agentRuns`).orderBy("startedAt", "desc").limit(10).get(),
  ]);
  const paused = !!ws.data()?.automationPaused;
  const providers = providerStatus();
  const inngestOk = missingVars("inngest").length === 0;
  const spent = spend.totalUsd ?? 0;

  return (
    <>
      <PageHeader
        title="Automation Center"
        subtitle="You stay in control: pause everything instantly, set spending limits and choose how autonomous publishing is."
        action={<PauseButton paused={paused} />}
      />

      {paused && <p className="mb-6 rounded-xl border border-bad/30 bg-bad/10 px-4 py-3 text-sm text-bad">Automation is paused. Scheduled research, generation and publishing are stopped. Manual actions still work.</p>}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <p className="text-xs uppercase tracking-wider text-muted">AI spend this month ({monthKey()})</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums">${spent.toFixed(2)}</p>
          <p className="mt-1 text-xs text-muted">
            Estimate of limit ${settings.monthlySpendLimitUsd}. Based on configured unit prices, not your provider invoice.
          </p>
          {Object.entries(spend.byKind ?? {}).length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-muted">
              {Object.entries(spend.byKind ?? {}).map(([k, v]) => (
                <li key={k} className="flex justify-between">
                  <span>{k}</span>
                  <span className="tabular-nums">${v.toFixed(2)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="sm:col-span-1 xl:col-span-3">
          <p className="text-xs uppercase tracking-wider text-muted">Systems</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {providers.map((p) => (
              <li key={p.name} className="flex items-center justify-between gap-3 text-sm">
                <span>{p.name}</span>
                {p.ok ? <Badge tone="good">Ready</Badge> : <Badge tone="bad">Missing {p.missing.join(", ")}</Badge>}
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 text-sm">
              <span>Background jobs (Inngest)</span>
              {inngestOk ? <Badge tone="good">Production keys set</Badge> : <Badge tone="warn">Dev mode or keys missing</Badge>}
            </li>
          </ul>
        </Card>
      </div>

      <section className="mb-10 space-y-3" aria-labelledby="cfg">
        <h2 id="cfg" className="text-sm font-medium text-muted">
          Automation settings
        </h2>
        <AutomationForm initial={settings} isDefault={!settingsDoc.exists} />
      </section>

      <section className="space-y-3" aria-labelledby="hist">
        <h2 id="hist" className="text-sm font-medium text-muted">
          Task execution history
        </h2>
        <Card>
          {jobs.length === 0 ? (
            <p className="text-sm text-muted">No tasks have run yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {jobs.map((j) => (
                <li key={j.id} className="py-2.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[13px]">{j.type}</span>
                    <span className="flex items-center gap-3 text-xs text-muted">
                      {fmt(j.createdAt)}
                      <Badge tone={j.status === "succeeded" ? "good" : j.status === "failed" ? "bad" : "warn"}>{j.status}</Badge>
                    </span>
                  </div>
                  {j.error && <p className="mt-1 text-xs text-bad">{j.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h3 className="mb-2 text-sm font-medium">Recent AI agent runs</h3>
          {runs.empty ? (
            <p className="text-sm text-muted">No agent runs yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {runs.docs.map((d) => {
                const r = d.data() as { agent: string; status: string; startedAt: number; costUsd?: number; error?: string };
                return (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>{r.agent}</span>
                    <span className="flex items-center gap-3 text-xs text-muted">
                      {r.costUsd != null && <span className="tabular-nums">${r.costUsd.toFixed(3)}</span>}
                      {fmt(r.startedAt)}
                      <Badge tone={r.status === "succeeded" ? "good" : r.status === "failed" ? "bad" : "warn"}>{r.status}</Badge>
                    </span>
                    {r.error && <span className="w-full text-xs text-bad">{r.error}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </section>
    </>
  );
}
