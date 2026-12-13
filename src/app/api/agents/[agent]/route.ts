import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { enqueue, type JobType } from "@/lib/jobs";
import { NotReadyError, requireReadyProfile } from "@/lib/brain-store";
import { assertBudget } from "@/lib/usage";
import { apiError } from "@/lib/http";

const AGENTS: Record<string, { type: JobType; event: string }> = {
  research: { type: "research", event: "agent/research.requested" },
  strategy: { type: "strategy", event: "agent/strategy.requested" },
  ideas: { type: "ideas", event: "agent/ideas.requested" },
  learning: { type: "learning", event: "analytics/learning.requested" },
  insights: { type: "insights", event: "analytics/insights.requested" },
};

const body = z.object({ count: z.number().int().min(1).max(14).optional() }).optional();

/** Manually trigger an agent run. Work happens in the background job runner; the UI polls /api/jobs. */
export async function POST(req: Request, ctx: { params: Promise<{ agent: string }> }) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const { agent } = await ctx.params;
    const def = AGENTS[agent];
    if (!def) return NextResponse.json({ error: "Unknown agent" }, { status: 404 });
    const b = body.parse(await req.json().catch(() => undefined));

    // Fail fast with the exact reason instead of queueing doomed work.
    if (agent !== "insights") await assertBudget(user.workspaceId);
    if (!["insights", "learning"].includes(agent)) await requireReadyProfile(user.workspaceId);

    const bucket = Math.floor(Date.now() / 60_000); // double-click protection: one manual run per minute per agent
    const res = await enqueue(user.workspaceId, def.type, `manual-${bucket}`, def.event, { count: b?.count });
    return NextResponse.json(res);
  } catch (err) {
    if (err instanceof NotReadyError) return NextResponse.json({ error: err.message, gaps: err.gaps }, { status: 409 });
    return apiError(err);
  }
}
