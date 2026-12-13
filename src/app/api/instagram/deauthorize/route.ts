import { NextResponse } from "next/server";
import { requireEnv } from "@/lib/env";
import { parseSignedRequest } from "@/lib/instagram/signed-request";
import { disconnect, findWorkspaceByIgUserId } from "@/lib/instagram/store";

/** Meta calls this when a user removes the app from their Instagram settings. */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const payload = parseSignedRequest(String(form.get("signed_request") ?? ""), requireEnv("instagram").INSTAGRAM_APP_SECRET);
    if (payload.user_id) {
      const wid = await findWorkspaceByIgUserId(String(payload.user_id));
      if (wid) await disconnect(wid, "system", "deauthorized_by_user_on_instagram");
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[instagram/deauthorize]", err);
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
