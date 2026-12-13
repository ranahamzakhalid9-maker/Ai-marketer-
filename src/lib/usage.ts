import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { DEFAULT_AUTOMATION, type AutomationSettings } from "@/lib/domain";

export class BudgetExceeded extends Error {
  constructor(public readonly spent: number, public readonly limit: number) {
    super(`Monthly AI spending limit reached ($${spent.toFixed(2)} of $${limit.toFixed(2)}). Raise the limit in Settings to continue.`);
    this.name = "BudgetExceeded";
  }
}
export class AutomationPaused extends Error {
  constructor() {
    super("Automation is paused. Resume it from the Automation Center.");
    this.name = "AutomationPaused";
  }
}

export const monthKey = (d = new Date()) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export async function getAutomationSettings(wid: string): Promise<AutomationSettings> {
  const snap = await adminDb().doc(`workspaces/${wid}/settings/automation`).get();
  return { ...DEFAULT_AUTOMATION, ...((snap.data() as Partial<AutomationSettings>) ?? {}) };
}

export async function getMonthlySpend(wid: string, key = monthKey()) {
  const snap = await adminDb().doc(`workspaces/${wid}/usage/${key}`).get();
  return (snap.data() as { totalUsd?: number; byKind?: Record<string, number> } | undefined) ?? { totalUsd: 0, byKind: {} };
}

/** Throws before any paid call if the workspace has hit its own monthly limit. */
export async function assertBudget(wid: string): Promise<void> {
  const [settings, usage] = await Promise.all([getAutomationSettings(wid), getMonthlySpend(wid)]);
  const spent = usage.totalUsd ?? 0;
  if (settings.monthlySpendLimitUsd > 0 && spent >= settings.monthlySpendLimitUsd) throw new BudgetExceeded(spent, settings.monthlySpendLimitUsd);
}

/** Autonomous jobs call this; user-initiated actions do not (a paused user can still work manually). */
export async function assertNotPaused(wid: string): Promise<void> {
  const snap = await adminDb().doc(`workspaces/${wid}`).get();
  if (snap.data()?.automationPaused) throw new AutomationPaused();
}

/** Costs are estimates from published unit prices (configurable), labelled as such in the UI. */
export async function recordCost(wid: string, kind: string, usd: number, detail: Record<string, unknown> = {}) {
  if (!(usd > 0)) return;
  await adminDb()
    .doc(`workspaces/${wid}/usage/${monthKey()}`)
    .set({ totalUsd: FieldValue.increment(usd), byKind: { [kind]: FieldValue.increment(usd) }, updatedAt: Date.now() }, { merge: true });
  await adminDb().collection(`workspaces/${wid}/usage/${monthKey()}/events`).add({ kind, usd, detail, at: Date.now() });
}
