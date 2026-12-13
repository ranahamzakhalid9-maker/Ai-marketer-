import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { getUserOrNull } from "@/lib/auth/session";
import { appUrl } from "@/lib/env";
import { IgApiError, exchangeCode, fetchProfile, toLongLived } from "@/lib/instagram/api";
import { ConnectionIssue, markStatus, saveConnection } from "@/lib/instagram/store";
import { audit } from "@/lib/audit";
import { getOnboarding } from "@/lib/business";
import type { OAuthState } from "@/lib/types";

function done(path: string, params: Record<string, string>) {
  const url = new URL(path, appUrl());
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url);
  res.cookies.set("ig_oauth_state", "", { path: "/api/instagram", maxAge: 0 });
  return res;
}
const fail = (msg: string) => done("/settings", { ig_error: msg });

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;

  // The user pressed "Cancel" or Meta rejected the request: show Meta's own explanation.
  if (p.get("error")) {
    const reason = p.get("error_description") ?? p.get("error_reason") ?? p.get("error")!;
    return fail(`Instagram authorisation was not completed: ${reason.replace(/\+/g, " ")}`);
  }

  const code = p.get("code")?.replace(/#_$/, "");
  const nonce = p.get("state");
  const cookieNonce = req.cookies.get("ig_oauth_state")?.value;
  if (!code || !nonce) return fail("Instagram returned an incomplete response (missing code or state).");
  if (!cookieNonce || cookieNonce !== nonce) return fail("Security check failed: the connection must be completed in the same browser that started it. Please try again.");

  const user = await getUserOrNull();
  if (!user) return done("/login", {});

  // State is single use: read-and-delete atomically.
  const stateRef = adminDb().doc(`oauthStates/${nonce}`);
  const state = await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(stateRef);
    if (!snap.exists) return null;
    tx.delete(stateRef);
    return snap.data() as OAuthState;
  });
  if (!state) return fail("This connection link was already used or has expired. Please start again.");
  if (state.expiresAt < Date.now()) return fail("The connection attempt expired (10 minutes). Please start again.");
  if (state.workspaceId !== user.workspaceId) return fail("Security check failed: this connection was started by a different account.");

  try {
    const short = await exchangeCode(code);
    const long = await toLongLived(short.accessToken);
    const profile = await fetchProfile(long.accessToken);
    await saveConnection({
      workspaceId: user.workspaceId,
      accessToken: long.accessToken,
      expiresInSec: long.expiresInSec,
      grantedScopes: short.permissions,
      profile,
    });
    const ob = await getOnboarding(user.workspaceId).catch(() => ({ completed: true }));
    return done(ob.completed ? "/settings" : "/onboarding", { ig_status: "connected" });
  } catch (err) {
    if (err instanceof ConnectionIssue) {
      await audit(user.workspaceId, "instagram.connect_rejected", "system", { reason: err.message });
      return fail(err.message);
    }
    if (err instanceof IgApiError) {
      await audit(user.workspaceId, "instagram.connect_failed", "system", { code: err.code ?? null, message: err.message });
      await markStatus(user.workspaceId, "error", err.display).catch(() => undefined);
      return fail(err.display);
    }
    console.error("[instagram/callback]", err);
    return fail("Unexpected server error while connecting Instagram. Check the server logs.");
  }
}
