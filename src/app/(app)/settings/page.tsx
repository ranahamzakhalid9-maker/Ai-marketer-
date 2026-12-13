import { requireUser } from "@/lib/auth/session";
import { envReport, missingVars } from "@/lib/env";
import { getSummary } from "@/lib/instagram/store";
import { Badge, Card, PageHeader } from "@/components/ui";
import { InstagramCard } from "./instagram-card";
import { NotificationsCard, SecurityCard } from "./extras";
import { adminDb } from "@/lib/firebase/admin";
import { providerStatus } from "@/lib/providers/status";
import Link from "next/link";

export const metadata = { title: "Settings" };

const LABEL: Record<string, string> = {
  app: "App URL",
  firebaseAdmin: "Firebase Admin (server)",
  firebaseClient: "Firebase Web (client)",
  encryption: "Token encryption key",
  instagram: "Meta / Instagram app",
  inngest: "Inngest (background jobs)",
  anthropic: "Claude API",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ig_error?: string; ig_status?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [summary, notifSnap] = await Promise.all([getSummary(user.workspaceId), adminDb().doc(`workspaces/${user.workspaceId}/settings/notifications`).get()]);
  const notif = (notifSnap.data() ?? {}) as { webhookUrl?: string; events?: ("publish_failed" | "production_failed" | "needs_reauth" | "budget_reached")[] };
  const providers = providerStatus();

  const igMissing = [...missingVars("instagram"), ...missingVars("encryption"), ...missingVars("app")];
  const configError = igMissing.length ? `Instagram cannot be connected until these server variables are set: ${igMissing.join(", ")}` : null;
  const report = envReport();

  return (
    <>
      <PageHeader title="Settings" subtitle="Connections, providers, permissions and security." />

      {sp.ig_status === "connected" && (
        <p role="status" className="mb-6 rounded-xl border border-good/30 bg-good/10 px-4 py-3 text-sm text-good">
          Instagram connected successfully.
        </p>
      )}
      {sp.ig_error && (
        <p role="alert" className="mb-6 rounded-xl border border-bad/30 bg-bad/10 px-4 py-3 text-sm text-bad">
          {sp.ig_error}
        </p>
      )}

      <div className="space-y-8">
        <section aria-labelledby="ig">
          <h2 id="ig" className="mb-3 text-sm font-medium text-muted">
            Instagram connection
          </h2>
          <InstagramCard summary={summary} configError={configError} />
        </section>

        <section aria-labelledby="cfg">
          <h2 id="cfg" className="mb-3 text-sm font-medium text-muted">
            Server configuration check
          </h2>
          <Card>
            <ul className="divide-y divide-line">
              {report.map((r) => (
                <li key={r.group} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span>{LABEL[r.group]}</span>
                  {r.ok ? <Badge tone="good">Configured</Badge> : <Badge tone="bad">Missing {r.missing.join(", ")}</Badge>}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">Only variable names are shown. Secret values never leave the server.</p>
          </Card>
        </section>

        <section aria-labelledby="prov">
          <h2 id="prov" className="mb-3 text-sm font-medium text-muted">
            AI, video and voice providers
          </h2>
          <Card>
            <ul className="divide-y divide-line">
              {providers.map((p) => (
                <li key={p.name} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span>{p.name}</span>
                  {p.ok ? <Badge tone="good">Configured</Badge> : <Badge tone="bad">Missing {p.missing.join(", ")}</Badge>}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">Provider keys live in server environment variables only. They are never stored in the database or sent to the browser.</p>
          </Card>
        </section>

        <section aria-labelledby="perm">
          <h2 id="perm" className="mb-3 text-sm font-medium text-muted">
            Publishing permissions
          </h2>
          <Card>
            <p className="text-sm text-muted">
              Autonomy level, approval mode, daily limits, posting days and times, and spending limits are in the{" "}
              <Link href="/automation" className="text-accent hover:underline">
                Automation Center
              </Link>
              . The Instagram permissions you granted are listed in the connection card above.
            </p>
          </Card>
        </section>

        <section aria-labelledby="notif">
          <h2 id="notif" className="mb-3 text-sm font-medium text-muted">
            Notifications
          </h2>
          <NotificationsCard initialUrl={notif.webhookUrl ?? ""} initialEvents={notif.events ?? ["publish_failed", "production_failed", "needs_reauth", "budget_reached"]} />
        </section>

        <section aria-labelledby="sec">
          <h2 id="sec" className="mb-3 text-sm font-medium text-muted">
            Security
          </h2>
          <SecurityCard />
        </section>
      </div>
    </>
  );
}
