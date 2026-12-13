import { DEFAULT_AUTOMATION } from "@/lib/domain";
import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuth, adminDb } from "@/lib/firebase/admin";
import { appUrl } from "@/lib/env";
import type { Workspace } from "@/lib/types";

export const SESSION_COOKIE = "__session";
export const SESSION_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;

export interface SessionUser {
  uid: string;
  email: string | null;
  name: string | null;
  workspaceId: string;
}

/** Returns the signed-in user or null. Verifies revocation, so disabled users are cut off. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  try {
    const decoded = await adminAuth().verifySessionCookie(cookie, true);
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      name: (decoded.name as string | undefined) ?? null,
      workspaceId: decoded.uid,
    };
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

/** For route handlers: returns null instead of redirecting. */
export async function getUserOrNull(): Promise<SessionUser | null> {
  return getSessionUser();
}

export async function ensureWorkspace(user: Pick<SessionUser, "workspaceId" | "uid" | "email" | "name">) {
  const ref = adminDb().doc(`workspaces/${user.workspaceId}`);
  const snap = await ref.get();
  if (snap.exists) return;
  const ws: Workspace = {
    ownerUid: user.uid,
    email: user.email,
    displayName: user.name,
    createdAt: Date.now(),
    automationPaused: false,
  };
  await ref.create(ws);
  // Stored so scheduled jobs (collection-group queries) can find this workspace. Defaults are conservative:
  // nothing is generated or published automatically; only read-only analytics is on.
  await adminDb().doc(`workspaces/${user.workspaceId}/settings/automation`).set(DEFAULT_AUTOMATION, { merge: true });
}

/**
 * CSRF guard for state-changing requests authenticated by cookie.
 * Requires the Origin header (sent by browsers on POST) to equal APP_URL's origin.
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  const expected = new URL(appUrl()).origin;
  if (origin !== expected) throw new Response("Cross-origin request rejected", { status: 403 });
}
