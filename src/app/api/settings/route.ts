import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { notify, validateWebhookUrl } from "@/lib/notify";
import { audit } from "@/lib/audit";
import { apiError } from "@/lib/http";

const EVENTS = ["publish_failed", "production_failed", "needs_reauth", "budget_reached"] as const;
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save_notifications"), webhookUrl: z.string().max(500), events: z.array(z.enum(EVENTS)) }),
  z.object({ action: z.literal("test_notification") }),
  z.object({ action: z.literal("revoke_sessions") }),
]);

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const wid = user.workspaceId;
    const b = Body.parse(await req.json());
    const ref = adminDb().doc(`workspaces/${wid}/settings/notifications`);

    if (b.action === "save_notifications") {
      if (b.webhookUrl) {
        const problem = await validateWebhookUrl(b.webhookUrl);
        if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      }
      await ref.set({ webhookUrl: b.webhookUrl, events: b.events });
      await audit(wid, "settings.notifications_updated", "user");
      return NextResponse.json({ ok: true });
    }
    if (b.action === "test_notification") {
      await notify(wid, "publish_failed", "This is a test notification. Your webhook works.");
      return NextResponse.json({ ok: true });
    }
    // Sign out everywhere: revokes refresh tokens; session cookies are verified with revocation checks.
    await adminAuth().revokeRefreshTokens(user.uid);
    await audit(wid, "auth.sessions_revoked", "user");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiError(err);
  }
}
