import { NextResponse } from "next/server";
import { getUserOrNull } from "@/lib/auth/session";
import { listJobs } from "@/lib/jobs";
import { apiError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    return NextResponse.json({ jobs: await listJobs(user.workspaceId, 15) });
  } catch (err) {
    return apiError(err);
  }
}
