import { NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth } from "@/lib/firebase/admin";
import { SESSION_COOKIE, SESSION_MAX_AGE_MS, assertSameOrigin, ensureWorkspace } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { EnvError } from "@/lib/env";

const body = z.object({ idToken: z.string().min(20) });

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { idToken } = body.parse(await req.json());
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(idToken, true);
    // Only mint a session from a fresh sign-in (prevents stolen old ID tokens being upgraded).
    if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
      return NextResponse.json({ error: "Sign-in is too old. Please sign in again." }, { status: 401 });
    }
    const cookie = await auth.createSessionCookie(idToken, { expiresIn: SESSION_MAX_AGE_MS });
    await ensureWorkspace({
      uid: decoded.uid,
      workspaceId: decoded.uid,
      email: decoded.email ?? null,
      name: (decoded.name as string | undefined) ?? null,
    });
    await audit(decoded.uid, "auth.sign_in", "user");

    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, cookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE_MS / 1000,
    });
    return res;
  } catch (err) {
    if (err instanceof Response) return err;
    if (err instanceof EnvError) return NextResponse.json({ error: err.message, missing: err.missing }, { status: 500 });
    if (err instanceof z.ZodError) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    console.error("[auth/session]", err);
    return NextResponse.json({ error: "Could not create session" }, { status: 401 });
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
  } catch (err) {
    if (err instanceof Response) return err;
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
