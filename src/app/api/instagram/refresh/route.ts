import { NextResponse } from "next/server";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { refreshConnection } from "@/lib/instagram/store";
import { IgApiError } from "@/lib/instagram/api";

/** Manual "Refresh now" from Settings. Scheduled refresh runs through Inngest. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
  } catch (e) {
    if (e instanceof Response) return e;
  }
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  try {
    return NextResponse.json(await refreshConnection(user.workspaceId));
  } catch (err) {
    if (err instanceof IgApiError) return NextResponse.json({ error: err.display }, { status: 502 });
    console.error("[instagram/refresh]", err);
    return NextResponse.json({ error: "Refresh failed" }, { status: 500 });
  }
}
