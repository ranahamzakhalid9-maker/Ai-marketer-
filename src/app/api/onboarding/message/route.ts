import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { getOnboarding, getProfile, patchProfile, saveOnboarding } from "@/lib/business";
import { onboardingTurn } from "@/lib/ai/agents/onboarding";
import { completeness } from "@/lib/domain";
import { audit } from "@/lib/audit";
import { apiError } from "@/lib/http";

export const maxDuration = 60;
const body = z.object({ text: z.string().trim().min(1).max(4000).nullable() });

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const { text } = body.parse(await req.json());
    const wid = user.workspaceId;

    const [profile, state] = await Promise.all([getProfile(wid), getOnboarding(wid)]);
    if (text === null && state.messages.length > 0) return NextResponse.json({ messages: state.messages, profile, ...completeness(profile) });

    const { output } = await onboardingTurn({ workspaceId: wid, profile, history: state.messages, userText: text });
    const next = await patchProfile(wid, output.profilePatch);
    const now = Date.now();
    const messages = [...state.messages, ...(text ? [{ role: "user" as const, content: text, at: now }] : []), { role: "assistant" as const, content: output.reply, at: now }];
    const c = completeness(next);
    await saveOnboarding(wid, messages, c.ready);
    if (c.ready && !state.completed) await audit(wid, "onboarding.completed", "system");
    return NextResponse.json({ messages, profile: next, ...c });
  } catch (err) {
    return apiError(err);
  }
}
