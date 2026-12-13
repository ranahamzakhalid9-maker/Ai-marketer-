import { Badge } from "@/components/ui";
import type { ReelStatus } from "@/lib/domain";

const MAP: Record<ReelStatus, { label: string; tone: "good" | "warn" | "bad" | "neutral" }> = {
  idea: { label: "Idea", tone: "neutral" },
  scripting: { label: "Writing script", tone: "warn" },
  producing: { label: "Producing video", tone: "warn" },
  needs_review: { label: "Needs your review", tone: "bad" },
  awaiting_approval: { label: "Awaiting approval", tone: "warn" },
  ready: { label: "Ready", tone: "good" },
  scheduled: { label: "Scheduled", tone: "good" },
  publishing: { label: "Publishing", tone: "warn" },
  published: { label: "Published", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  rejected: { label: "Rejected", tone: "neutral" },
};

export function ReelStatusBadge({ status }: { status: ReelStatus }) {
  const m = MAP[status];
  return <Badge tone={m.tone}>{m.label}</Badge>;
}
