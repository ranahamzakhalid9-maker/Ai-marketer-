import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { getReel, reelsCol, transition, updateReel } from "@/lib/reels";
import { enqueue } from "@/lib/jobs";
import { ScriptSchema } from "@/lib/domain";
import { deterministicChecks } from "@/lib/compliance";
import { getProfile } from "@/lib/business";
import { reviewScript } from "@/lib/ai/agents/script";
import { getAutomationSettings, assertBudget } from "@/lib/usage";
import { nextSlots } from "@/lib/scheduler";
import { adminStorage } from "@/lib/firebase/admin";
import { audit } from "@/lib/audit";
import { apiError } from "@/lib/http";

export const maxDuration = 60;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("produce") }),
  z.object({ action: z.literal("regenerate_video") }),
  z.object({ action: z.literal("regenerate_script") }),
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("reject") }),
  z.object({ action: z.literal("publish_now") }),
  z.object({ action: z.literal("retry_publish") }),
  z.object({ action: z.literal("delete") }),
  z.object({ action: z.literal("reschedule"), scheduledFor: z.number().int().positive() }),
  z.object({ action: z.literal("edit_caption"), caption: z.string().max(2200), hashtags: z.array(z.string()).max(30) }),
  z.object({ action: z.literal("edit_script"), script: ScriptSchema }),
]);

const bucket = () => Math.floor(Date.now() / 60_000);
const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return fail(401, "Not signed in");
    const wid = user.workspaceId;
    const { id } = await ctx.params;
    const body = Body.parse(await req.json());
    const reel = await getReel(wid, id);
    if (!reel) return fail(404, "Reel not found");
    const busy = ["scripting", "producing", "publishing"].includes(reel.status);

    switch (body.action) {
      case "produce": {
        if (busy) return fail(409, `This Reel is already ${reel.status}.`);
        if (reel.status === "published") return fail(409, "Already published.");
        if (reel.quality && !reel.quality.pass) return fail(409, "Fix the quality blockers first (edit the script), then generate the video.");
        await assertBudget(wid);
        return NextResponse.json(await enqueue(wid, "produce", `${id}-m${bucket()}`, "reel/produce.requested", { reelId: id, auto: false }, id));
      }
      case "regenerate_video": {
        if (busy) return fail(409, `This Reel is already ${reel.status}.`);
        if (reel.status === "published") return fail(409, "A published Reel cannot be regenerated.");
        if (!reel.script) return fail(409, "No script yet. Use Generate video.");
        await assertBudget(wid);
        await updateReel(wid, id, { assets: { warnings: [] }, status: "idea", error: null });
        return NextResponse.json(await enqueue(wid, "produce", `${id}-m${bucket()}`, "reel/produce.requested", { reelId: id, auto: false }, id));
      }
      case "regenerate_script": {
        if (busy || reel.status === "published") return fail(409, `This Reel is ${reel.status}.`);
        await assertBudget(wid);
        await reelsCol(wid).doc(id).update({ script: null, quality: null, assets: null, status: "idea", error: null, updatedAt: Date.now() });
        return NextResponse.json(await enqueue(wid, "produce", `${id}-m${bucket()}`, "reel/produce.requested", { reelId: id, auto: false }, id));
      }
      case "edit_caption": {
        if (!reel.script) return fail(409, "No script yet.");
        if (busy || reel.status === "published") return fail(409, `Cannot edit a Reel that is ${reel.status}.`);
        const script = { ...reel.script, caption: body.caption, hashtags: body.hashtags };
        const blockers = deterministicChecks(script, await getProfile(wid)).filter((i) => i.severity === "blocker");
        if (blockers.length) return NextResponse.json({ error: blockers.map((b) => b.problem).join(" ") }, { status: 400 });
        await updateReel(wid, id, { script });
        return NextResponse.json({ ok: true });
      }
      case "edit_script": {
        if (busy || reel.status === "published") return fail(409, `Cannot edit a Reel that is ${reel.status}.`);
        // Editing scenes invalidates the rendered video; re-run the quality review on the new text.
        await assertBudget(wid);
        const quality = await reviewScript(wid, body.script, id);
        await reelsCol(wid).doc(id).update({ script: body.script, quality, assets: null, status: quality.pass ? "idea" : "needs_review", error: null, updatedAt: Date.now() });
        await audit(wid, "reel.script_edited", "user", { reelId: id });
        return NextResponse.json({ ok: true, quality });
      }
      case "approve": {
        if (!reel.assets?.videoPath) return fail(409, "Generate the video before approving.");
        if (reel.quality && !reel.quality.pass) return fail(409, "Resolve the quality blockers before approving.");
        let when = reel.scheduledFor;
        if (!when || when < Date.now()) {
          const settings = await getAutomationSettings(wid);
          const taken = (await reelsCol(wid).where("status", "in", ["scheduled"]).get()).docs.map((d) => d.data().scheduledFor as number).filter(Boolean);
          when = nextSlots(settings, 1, new Date(), taken)[0];
        }
        const ok = await transition(wid, id, ["awaiting_approval", "ready", "needs_review", "scheduled"], "scheduled", { approvedAt: Date.now(), scheduledFor: when });
        if (!ok) return fail(409, `Cannot approve a Reel that is ${reel.status}.`);
        await audit(wid, "reel.approved", "user", { reelId: id });
        return NextResponse.json({ ok: true, scheduledFor: when });
      }
      case "reject": {
        if (busy || reel.status === "published") return fail(409, `Cannot reject a Reel that is ${reel.status}.`);
        await updateReel(wid, id, { status: "rejected" });
        return NextResponse.json({ ok: true });
      }
      case "reschedule": {
        if (busy || reel.status === "published") return fail(409, `Cannot reschedule a Reel that is ${reel.status}.`);
        await updateReel(wid, id, { scheduledFor: body.scheduledFor });
        return NextResponse.json({ ok: true });
      }
      case "publish_now":
      case "retry_publish": {
        if (!reel.assets?.videoPath) return fail(409, "No finished video to publish.");
        if (reel.publish?.mediaId || reel.status === "published") return fail(409, "This Reel is already published.");
        if (busy) return fail(409, `This Reel is already ${reel.status}.`);
        return NextResponse.json(await enqueue(wid, "publish", `${id}-${reel.publish?.attempts ?? 0}-m${bucket()}`, "reel/publish.requested", { reelId: id, manual: true, auto: false }, id));
      }
      case "delete": {
        if (busy) return fail(409, `Cannot delete while ${reel.status}.`);
        const [files] = await adminStorage().bucket().getFiles({ prefix: `workspaces/${wid}/generated/${id}/` });
        await Promise.all(files.map((f) => f.delete({ ignoreNotFound: true })));
        await reelsCol(wid).doc(id).delete();
        return NextResponse.json({ ok: true });
      }
    }
  } catch (err) {
    return apiError(err);
  }
}
