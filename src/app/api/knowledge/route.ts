import { NextResponse } from "next/server";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { BusinessProfileSchema, completeness } from "@/lib/domain";
import { replaceProfile } from "@/lib/business";
import { audit } from "@/lib/audit";
import { apiError } from "@/lib/http";

/** The owner's edits are authoritative: this replaces the stored profile (so deletions work). */
export async function PUT(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const profile = BusinessProfileSchema.parse(await req.json());
    await replaceProfile(user.workspaceId, profile);
    await audit(user.workspaceId, "knowledge.updated", "user");
    return NextResponse.json({ ok: true, ...completeness(profile) });
  } catch (err) {
    return apiError(err);
  }
}
