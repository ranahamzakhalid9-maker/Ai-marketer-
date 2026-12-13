"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, buttonClass } from "@/components/ui";
import type { AutomationSettings } from "@/lib/domain";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Toggle({ label, hint, on, set }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function AutomationForm({ initial, isDefault }: { initial: AutomationSettings; isDefault: boolean }) {
  const router = useRouter();
  const [s, setS] = useState<AutomationSettings>(() => (isDefault ? { ...initial, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || initial.timezone } : initial));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const up = <K extends keyof AutomationSettings>(k: K, v: AutomationSettings[K]) => setS((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/automation", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(s) });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Save failed");
      setMsg({ ok: true, text: "Saved." });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Save failed" });
    } finally {
      setBusy(false);
    }
  }

  const input = "mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent";
  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <h3 className="text-sm font-medium">Publishing</h3>
        <Toggle label="Publish automatically" hint="Approved, scheduled Reels are published at their slot. Off means you publish manually." on={s.autoPublish} set={(v) => up("autoPublish", v)} />
        <Toggle label="Require my approval before anything can be scheduled" hint="Recommended. Turn off only when you trust the output enough for fully autonomous posting." on={s.approvalRequired} set={(v) => up("approvalRequired", v)} />
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="text-sm">
            <span className="text-muted">Max Reels per day</span>
            <input type="number" min={1} max={10} value={s.maxReelsPerDay} onChange={(e) => up("maxReelsPerDay", Number(e.target.value))} className={input} />
          </label>
          <label className="text-sm">
            <span className="text-muted">Timezone (IANA)</span>
            <input value={s.timezone} onChange={(e) => up("timezone", e.target.value)} className={input} />
          </label>
          <label className="text-sm">
            <span className="text-muted">Posting times (HH:MM, comma separated)</span>
            <input value={s.preferredTimes.join(", ")} onChange={(e) => up("preferredTimes", e.target.value.split(",").map((x) => x.trim()).filter(Boolean))} className={input} />
          </label>
        </div>
        <fieldset>
          <legend className="text-sm text-muted">Preferred days</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {DAYS.map((d, i) => {
              const on = s.preferredDays.includes(i);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => up("preferredDays", on ? s.preferredDays.filter((x) => x !== i) : [...s.preferredDays, i].sort())} className={`rounded-lg border px-3 py-1.5 text-sm transition ${on ? "border-accent bg-accent/20" : "border-line text-muted hover:bg-white/5"}`}>
                  {d}
                </button>
              );
            })}
          </div>
        </fieldset>
        <label className="block text-sm">
          <span className="text-muted">Content categories to avoid (one per line)</span>
          <textarea rows={3} value={s.avoidCategories.join("\n")} onChange={(e) => up("avoidCategories", e.target.value.split("\n").map((x) => x.trim()).filter(Boolean))} className={input} />
        </label>
      </Card>

      <Card className="space-y-4">
        <h3 className="text-sm font-medium">Autonomous work</h3>
        <Toggle label="Research automatically every week" hint="Refreshes market and competitor research, then updates the strategy." on={s.autoResearch} set={(v) => up("autoResearch", v)} />
        <Toggle label="Create Reels automatically" hint="Keeps a buffer of ideas and produced videos ready. Uses AI and video credits." on={s.autoGenerate} set={(v) => up("autoGenerate", v)} />
        <label className="block max-w-xs text-sm">
          <span className="text-muted">Reels to keep in the pipeline</span>
          <input type="number" min={0} max={14} value={s.bufferTarget} onChange={(e) => up("bufferTarget", Number(e.target.value))} className={input} />
        </label>
        <Toggle label="Collect Instagram insights and analyse performance automatically" hint="Read-only. Publishes nothing." on={s.autoAnalytics} set={(v) => up("autoAnalytics", v)} />
        <Toggle label="Update the strategy automatically when learning is reliable" hint="Only after the analysis reaches medium or high confidence." on={s.autoOptimize} set={(v) => up("autoOptimize", v)} />
      </Card>

      <Card className="space-y-3">
        <h3 className="text-sm font-medium">Spending limit</h3>
        <label className="block max-w-xs text-sm">
          <span className="text-muted">Monthly AI and video limit (USD, 0 = no limit)</span>
          <input type="number" min={0} step={1} value={s.monthlySpendLimitUsd} onChange={(e) => up("monthlySpendLimitUsd", Number(e.target.value))} className={input} />
        </label>
        <p className="text-xs text-muted">Every paid call checks this limit first. Costs are estimates from configurable unit prices.</p>
      </Card>

      <div className="flex items-center gap-4">
        <button onClick={save} disabled={busy} className={buttonClass()}>
          {busy ? "Saving…" : "Save settings"}
        </button>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-good" : "text-sm text-bad"}>
            {msg.text}
          </p>
        )}
      </div>
    </div>
  );
}
