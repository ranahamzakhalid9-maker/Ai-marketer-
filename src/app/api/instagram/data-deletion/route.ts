import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { appUrl, requireEnv } from "@/lib/env";
import { parseSignedRequest } from "@/lib/instagram/signed-request";
import { disconnect, findWorkspaceByIgUserId } from "@/lib/instagram/store";
import { audit } from "@/lib/audit";

/**
 * Meta "Data Deletion Request" callback (required for App Review).
 * Phase 2 removes the stored token and Instagram connection data immediately.
 * Later phases must extend this to purge analytics/insight data derived from the account.
 */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const payload = parseSignedRequest(String(form.get("signed_request") ?? ""), requireEnv("instagram").INSTAGRAM_APP_SECRET);
    const code = randomUUID();
    if (payload.user_id) {
      const wid = await findWorkspaceByIgUserId(String(payload.user_id));
      if (wid) {
        await disconnect(wid, "system", "data_deletion_request");
        await audit(wid, "instagram.data_deletion_request", "system", { confirmationCode: code });
      }
    }
    return NextResponse.json({ url: `${appUrl()}/data-deletion?code=${code}`, confirmation_code: code });
  } catch (err) {
    console.error("[instagram/data-deletion]", err);
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
