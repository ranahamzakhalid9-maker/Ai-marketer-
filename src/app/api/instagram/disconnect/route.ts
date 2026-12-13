import { NextResponse } from "next/server";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { disconnect } from "@/lib/instagram/store";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
  } catch (e) {
    if (e instanceof Response) return e;
  }
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await disconnect(user.workspaceId, "user", "user_request");
  return NextResponse.json({ ok: true });
}
