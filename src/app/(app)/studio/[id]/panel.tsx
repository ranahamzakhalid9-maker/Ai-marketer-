"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, buttonClass } from "@/components/ui";
import type { Idea, ReelStatus, Script } from "@/lib/domain";

interface Props {
  id: string;
  status: ReelStatus;
  idea: Idea;
  script: Script | null;
  quality: { pass: boolean; issues: { severity: "blocker" | "warning"; problem: string; fix?: string }[] } | null;
  error: string | null;
  scheduledFor: number | null;
  videoUrl: string | null;
  coverUrl: string | null;
  warnings: string[];
  meta: { durationSec: number | null; width: number | null; height: number | null } | null;
  publish: { mediaId: string | null; permalink: string | null; publishedAt: number | null; lastError: string | null; attempts: number } | null;
}

const fmt = (d: number) => new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const WORKING: ReelStatus[] = ["scripting", "producing", "publishing"];

export function ReelPanel(p: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [caption, setCaption] = useState(p.script?.caption ?? "");
  const [tags, setTags] = useState((p.script?.hashtags ?? []).join(" "));
  const [scenes, setScenes] = useState(p.script?.scenes ?? []);
  const working = WORKING.includes(p.status);
  const locked = working || p.status === "published";

  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => router.refresh(), 6000);
    return () => clearInterval(t);
  }, [working, router]);
  useEffect(() => {
    setCaption(p.script?.caption ?? "");
    setTags((p.script?.hashtags ?? []).join(" "));
    setScenes(p.script?.scenes ?? []);
  }, [p.script]);

  async function act(action: string, extra: object = {}, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(action);
    setMsg(null);
    try {
      const res = await fetch(`/api/reels/${p.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Request failed");
      if (action === "delete") {
        router.replace("/studio");
        return;
      }
      setMsg({ ok: true, text: "Done." });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Request failed" });
    } finally {
      setBusy(null);
    }
  }

  const hasVideo = !!p.videoUrl;
  const blockers = p.quality?.issues.filter((i) => i.severity === "blocker") ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      <div className="space-y-4">
        <div className="overflow-hidden rounded-2xl border border-line bg-black">
          {hasVideo ? (
            <video src={p.videoUrl!} poster={p.coverUrl ?? undefined} controls playsInline className="aspect-[9/16] w-full" />
          ) : (
            <div className="grid aspect-[9/16] place-items-center px-8 text-center text-sm text-muted">{working ? "Working on it. This page refreshes automatically." : "No video yet. A video appears here only after a provider has generated it."}</div>
          )}
        </div>
        {p.meta?.durationSec && (
          <p className="text-xs text-muted">
            {p.meta.width}×{p.meta.height} · {p.meta.durationSec.toFixed(1)}s
          </p>
        )}
        {p.warnings.map((w) => (
          <p key={w} className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
            {w}
          </p>
        ))}
        {p.publish?.permalink && (
          <a href={p.publish.permalink} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost") + " w-full"}>
            View on Instagram
          </a>
        )}
      </div>

      <div className="space-y-6">
        <Card className="space-y-3">
          <div className="flex flex-wrap gap-3">
            {!p.script || p.status === "idea" ? (
              <button disabled={!!busy || locked} onClick={() => act("produce")} className={buttonClass()}>
                {busy === "produce" ? "Starting…" : p.script ? "Generate video" : "Write script and generate video"}
              </button>
            ) : null}
            {(p.status === "awaiting_approval" || p.status === "ready" || p.status === "needs_review") && hasVideo && (
              <button disabled={!!busy || blockers.length > 0} onClick={() => act("approve")} className={buttonClass()}>
                Approve and schedule
              </button>
            )}
            {hasVideo && p.status !== "published" && !working && (
              <button disabled={!!busy} onClick={() => act("publish_now", {}, "Publish this Reel to Instagram now?")} className={buttonClass("ghost")}>
                Publish now
              </button>
            )}
            {p.status === "failed" && (
              <button disabled={!!busy} onClick={() => act("retry_publish")} className={buttonClass("ghost")}>
                Retry publishing
              </button>
            )}
            {p.script && !locked && (
              <button disabled={!!busy} onClick={() => act("regenerate_video", {}, "Regenerate the video from the current script? This uses video credits.")} className={buttonClass("ghost")}>
                Regenerate video
              </button>
            )}
            {!locked && (
              <button disabled={!!busy} onClick={() => act("regenerate_script", {}, "Discard the script and write a new one?")} className={buttonClass("ghost")}>
                New script
              </button>
            )}
            {!locked && p.status !== "rejected" && (
              <button disabled={!!busy} onClick={() => act("reject")} className={buttonClass("danger")}>
                Reject
              </button>
            )}
            {!working && (
              <button disabled={!!busy} onClick={() => act("delete", {}, "Delete this Reel and its files?")} className={buttonClass("danger")}>
                Delete
              </button>
            )}
          </div>
          {p.scheduledFor && p.status !== "published" && <p className="text-sm text-muted">Scheduled for {fmt(p.scheduledFor)}</p>}
          {p.publish?.publishedAt && <p className="text-sm text-good">Published {fmt(p.publish.publishedAt)}</p>}
          {(p.error || p.publish?.lastError) && (
            <p role="alert" className="text-sm text-bad">
              {p.publish?.lastError ?? p.error}
            </p>
          )}
          {msg && (
            <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-good" : "text-sm text-bad"}>
              {msg.text}
            </p>
          )}
        </Card>

        {p.quality && p.quality.issues.length > 0 && (
          <Card>
            <h2 className="text-sm font-medium">Quality check {p.quality.pass ? "(passed)" : "(blocked)"}</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {p.quality.issues.map((i, k) => (
                <li key={k} className={i.severity === "blocker" ? "text-bad" : "text-warn"}>
                  <span className="font-medium">{i.severity === "blocker" ? "Blocker" : "Warning"}:</span> {i.problem}
                  {i.fix && <span className="text-muted"> Fix: {i.fix}</span>}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="space-y-3">
          <h2 className="text-sm font-medium">Idea</h2>
          <p className="text-sm text-muted">{p.idea.angle}</p>
          <p className="text-xs text-muted">
            Why now: {p.idea.whyNow}
            {p.idea.experiment ? ` · Experiment: ${p.idea.experiment}` : ""}
          </p>
        </Card>

        {p.script && (
          <>
            <Card className="space-y-3">
              <h2 className="text-sm font-medium">Caption and hashtags</h2>
              <p className="text-xs text-muted">Caption edits do not require a new video.</p>
              <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={5} disabled={locked} className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent" />
              <input value={tags} onChange={(e) => setTags(e.target.value)} disabled={locked} aria-label="Hashtags" className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-accent" />
              <button disabled={!!busy || locked} onClick={() => act("edit_caption", { caption, hashtags: tags.split(/\s+/).filter(Boolean) })} className={buttonClass("ghost")}>
                Save caption
              </button>
            </Card>

            <Card className="space-y-4">
              <h2 className="text-sm font-medium">Script and storyboard</h2>
              <p className="text-xs text-muted">Hook: {p.script.hook}. Editing scenes discards the rendered video and re-runs the quality check.</p>
              {scenes.map((s, i) => (
                <div key={s.index} className="space-y-2 rounded-xl border border-line p-3">
                  <p className="text-xs uppercase tracking-wider text-muted">
                    Scene {s.index} · {s.durationSec}s
                  </p>
                  <label className="block text-xs text-muted">
                    Voiceover / subtitle
                    <textarea rows={2} disabled={locked} value={s.voiceoverLine} onChange={(e) => setScenes(scenes.map((x, j) => (j === i ? { ...x, voiceoverLine: e.target.value } : x)))} className="mt-1 w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm text-text outline-none focus:border-accent" />
                  </label>
                  <label className="block text-xs text-muted">
                    On-screen text
                    <input disabled={locked} value={s.onScreenText} onChange={(e) => setScenes(scenes.map((x, j) => (j === i ? { ...x, onScreenText: e.target.value } : x)))} className="mt-1 w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm text-text outline-none focus:border-accent" />
                  </label>
                  <label className="block text-xs text-muted">
                    Visual prompt
                    <textarea rows={2} disabled={locked} value={s.visualPrompt} onChange={(e) => setScenes(scenes.map((x, j) => (j === i ? { ...x, visualPrompt: e.target.value } : x)))} className="mt-1 w-full rounded-lg border border-line bg-bg px-2.5 py-1.5 text-sm text-text outline-none focus:border-accent" />
                  </label>
                </div>
              ))}
              <button disabled={!!busy || locked} onClick={() => act("edit_script", { script: { ...p.script, scenes } }, "Saving scene changes discards the current video. Continue?")} className={buttonClass("ghost")}>
                Save scenes and re-check
              </button>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
