import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getUserOrNull } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { appUrl, EnvError } from "@/lib/env";
import { buildAuthorizeUrl } from "@/lib/instagram/api";
import type { OAuthState } from "@/lib/types";

const back = (msg: string) => `/settings?ig_error=${encodeURIComponent(msg)}`;

export async function GET() {
  const user = await getUserOrNull();
  if (!user) return NextResponse.redirect(new URL("/login", appUrlSafe()));

  try {
    const nonce = randomBytes(24).toString("base64url");
    const now = Date.now();
    const state: OAuthState = { workspaceId: user.workspaceId, createdAt: now, expiresAt: now + 10 * 60 * 1000 };
    await adminDb().doc(`oauthStates/${nonce}`).set(state);

    const res = NextResponse.redirect(buildAuthorizeUrl(nonce));
    // Binds the flow to this browser: callback must present both the cookie and the stored state.
    res.cookies.set("ig_oauth_state", nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/instagram",
      maxAge: 600,
    });
    return res;
  } catch (err) {
    const msg =
      err instanceof EnvError
        ? `Instagram is not configured on the server. Missing: ${err.missing.join(", ")}`
        : "Could not start Instagram connection.";
    if (!(err instanceof EnvError)) console.error("[instagram/connect]", err);
    return NextResponse.redirect(new URL(back(msg), appUrlSafe()));
  }
}

function appUrlSafe(): string {
  try {
    return appUrl();
  } catch {
    return "http://localhost:3000";
  }
}
