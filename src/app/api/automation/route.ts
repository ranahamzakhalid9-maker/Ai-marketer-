import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { AutomationSettingsSchema } from "@/lib/domain";
import { adminDb } from "@/lib/firebase/admin";
import { getSummary } from "@/lib/instagram/store";
import { audit } from "@/lib/audit";
import { apiError } from "@/lib/http";

export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const s = AutomationSettingsSchema.parse(await req.json());
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: s.timezone });
    } catch {
      return NextResponse.json({ error: `"${s.timezone}" is not a valid IANA timezone (for example Asia/Karachi).` }, { status: 400 });
    }
    if (s.autoPublish) {
      const ig = await getSummary(user.workspaceId);
      if (ig.status !== "connected" || !ig.canPublish) {
        return NextResponse.json({ error: "Automatic publishing needs a connected Instagram account with the publishing permission. Connect it in Settings first." }, { status: 409 });
      }
    }
    await adminDb().doc(`workspaces/${user.workspaceId}/settings/automation`).set(s);
    await audit(user.workspaceId, "automation.settings_updated", "user", { autoPublish: s.autoPublish, approvalRequired: s.approvalRequired, autoGenerate: s.autoGenerate });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiError(err);
  }
}

const pause = z.object({ paused: z.boolean() });

/** Emergency pause: stops every autonomous job (research, generation, publishing). Manual actions still work. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const { paused } = pause.parse(await req.json());
    await adminDb().doc(`workspaces/${user.workspaceId}`).set({ automationPaused: paused }, { merge: true });
    await audit(user.workspaceId, paused ? "automation.paused" : "automation.resumed", "user");
    return NextResponse.json({ ok: true, paused });
  } catch (err) {
    return apiError(err);
  }
}
