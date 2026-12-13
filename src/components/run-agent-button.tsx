"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { buttonClass } from "@/components/ui";

interface Job {
  id: string;
  type: string;
  status: "queued" | "running" | "succeeded" | "failed";
  error?: string | null;
}

/** Starts a background agent run and follows the job until it finishes, showing the exact error on failure. */
export function RunAgentButton({ agent, label, count, variant = "primary" }: { agent: string; label: string; count?: number; variant?: "primary" | "ghost" }) {
  const router = useRouter();
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch("/api/jobs", { cache: "no-store" });
        const j = (await res.json()) as { jobs?: Job[] };
        const found = j.jobs?.find((x) => x.id === jobId) ?? null;
        if (stop) return;
        setJob(found);
        if (found && (found.status === "succeeded" || found.status === "failed")) {
          setJobId(null);
          router.refresh();
          return;
        }
      } catch {
        /* keep polling */
      }
      if (!stop) setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [jobId, router]);

  async function start() {
    setStarting(true);
    setErr(null);
    setJob(null);
    try {
      const res = await fetch(`/api/agents/${agent}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(count ? { count } : {}) });
      const j = (await res.json()) as { error?: string; jobId?: string };
      if (!res.ok || !j.jobId) throw new Error(j.error ?? "Could not start");
      setJobId(j.jobId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not start");
    } finally {
      setStarting(false);
    }
  }

  const running = !!jobId;
  return (
    <div className="space-y-2">
      <button onClick={start} disabled={starting || running} className={buttonClass(variant)}>
        {running ? `${job?.status === "running" ? "Running" : "Queued"}…` : label}
      </button>
      {err && (
        <p role="alert" className="max-w-md text-sm text-bad">
          {err}
        </p>
      )}
      {job?.status === "failed" && (
        <p role="alert" className="max-w-md text-sm text-bad">
          {job.error}
        </p>
      )}
    </div>
  );
}
