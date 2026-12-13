import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import type { InstagramSecret, InstagramStatus, InstagramSummary } from "@/lib/types";
import { IgApiError, accountEligibilityIssue, evaluateScopes, fetchProfile, refreshLongLived, type IgProfile } from "./api";
import { audit } from "@/lib/audit";

const secretRef = (wid: string) => adminDb().doc(`instagramConnections/${wid}`);
const summaryRef = (wid: string) => adminDb().doc(`workspaces/${wid}/integrations/instagram`);

export const emptySummary = (): InstagramSummary => ({
  status: "disconnected",
  igUserId: null,
  username: null,
  name: null,
  accountType: null,
  profilePictureUrl: null,
  followersCount: null,
  mediaCount: null,
  grantedScopes: [],
  missingScopes: [],
  canPublish: false,
  canReadInsights: false,
  tokenExpiresAt: null,
  lastRefreshedAt: null,
  connectedAt: null,
  lastError: null,
  updatedAt: Date.now(),
});

export async function getSummary(wid: string): Promise<InstagramSummary> {
  const snap = await summaryRef(wid).get();
  return snap.exists ? (snap.data() as InstagramSummary) : emptySummary();
}

export class ConnectionIssue extends Error {}

/**
 * Persist a freshly authorised connection. Throws ConnectionIssue with a user-facing reason
 * if the account/permissions cannot support the product. Nothing is stored in that case.
 */
export async function saveConnection(args: {
  workspaceId: string;
  accessToken: string;
  expiresInSec: number;
  grantedScopes: string[];
  profile: IgProfile;
}): Promise<void> {
  const { workspaceId: wid, accessToken, expiresInSec, grantedScopes, profile } = args;

  const eligibility = accountEligibilityIssue(profile.accountType);
  if (eligibility) throw new ConnectionIssue(eligibility);

  const { missing, canPublish, canReadInsights } = evaluateScopes(grantedScopes);
  const now = Date.now();
  const secret: InstagramSecret = {
    workspaceId: wid,
    igUserId: profile.userId,
    accessTokenEnc: encryptSecret(accessToken, wid),
    tokenIssuedAt: now,
    tokenExpiresAt: now + expiresInSec * 1000,
    status: "connected",
    updatedAt: now,
  };
  const summary: InstagramSummary = {
    status: "connected",
    igUserId: profile.userId,
    username: profile.username,
    name: profile.name,
    accountType: profile.accountType,
    profilePictureUrl: profile.profilePictureUrl,
    followersCount: profile.followersCount,
    mediaCount: profile.mediaCount,
    grantedScopes,
    missingScopes: [...missing],
    canPublish,
    canReadInsights,
    tokenExpiresAt: secret.tokenExpiresAt,
    lastRefreshedAt: now,
    connectedAt: now,
    lastError: missing.length
      ? `The following permissions were not granted: ${missing.join(", ")}. Features that need them are disabled until you reconnect and approve them.`
      : null,
    updatedAt: now,
  };
  const batch = adminDb().batch();
  batch.set(secretRef(wid), secret);
  batch.set(summaryRef(wid), summary);
  await batch.commit();
  await audit(wid, "instagram.connected", "user", { username: profile.username, accountType: profile.accountType ?? null });
}

export async function markStatus(wid: string, status: InstagramStatus, lastError: string | null) {
  const now = Date.now();
  const batch = adminDb().batch();
  batch.set(secretRef(wid), { status, updatedAt: now }, { merge: true });
  batch.set(summaryRef(wid), { status, lastError, updatedAt: now }, { merge: true });
  await batch.commit();
}

/** Remove the stored token and mark the workspace disconnected. */
export async function disconnect(wid: string, actor: "user" | "system" = "user", reason = "user_request") {
  const batch = adminDb().batch();
  batch.delete(secretRef(wid));
  batch.set(summaryRef(wid), { ...emptySummary(), lastError: null }, { merge: false });
  await batch.commit();
  await audit(wid, "instagram.disconnected", actor, { reason });
}

/** Decrypts the token for server-side use only (publishing, insights). */
export async function getAccessToken(wid: string): Promise<{ token: string; igUserId: string; expiresAt: number } | null> {
  const snap = await secretRef(wid).get();
  if (!snap.exists) return null;
  const s = snap.data() as InstagramSecret;
  if (s.status !== "connected") return null;
  return { token: decryptSecret(s.accessTokenEnc, wid), igUserId: s.igUserId, expiresAt: s.tokenExpiresAt };
}

export type RefreshOutcome =
  | { result: "refreshed"; expiresAt: number }
  | { result: "skipped"; reason: string }
  | { result: "needs_reauth"; reason: string };

/**
 * Refresh a long-lived token (idempotent: tokens younger than 24h are skipped, per Meta's rule).
 * Retryable API failures are re-thrown so the job runner can retry with backoff.
 */
export async function refreshConnection(wid: string, force = false): Promise<RefreshOutcome> {
  const snap = await secretRef(wid).get();
  if (!snap.exists) return { result: "skipped", reason: "No Instagram connection stored" };
  const s = snap.data() as InstagramSecret;
  if (s.status !== "connected") return { result: "skipped", reason: `Connection status is ${s.status}` };

  const now = Date.now();
  if (!force && now - s.tokenIssuedAt < 24 * 3600 * 1000) {
    return { result: "skipped", reason: "Token is younger than 24 hours; Meta does not allow refreshing yet" };
  }
  if (s.tokenExpiresAt <= now) {
    const reason = "The Instagram token has expired. Reconnect your account.";
    await markStatus(wid, "needs_reauth", reason);
    return { result: "needs_reauth", reason };
  }

  try {
    const token = decryptSecret(s.accessTokenEnc, wid);
    const fresh = await refreshLongLived(token);
    const expiresAt = now + fresh.expiresInSec * 1000;
    let profile: IgProfile | null = null;
    try {
      profile = await fetchProfile(fresh.accessToken); // also refreshes the short-lived profile picture URL
    } catch (e) {
      console.warn("[instagram] profile refresh failed after token refresh", e);
    }
    const batch = adminDb().batch();
    batch.set(secretRef(wid), { accessTokenEnc: encryptSecret(fresh.accessToken, wid), tokenIssuedAt: now, tokenExpiresAt: expiresAt, updatedAt: now }, { merge: true });
    batch.set(
      summaryRef(wid),
      {
        tokenExpiresAt: expiresAt,
        lastRefreshedAt: now,
        updatedAt: now,
        ...(profile
          ? { profilePictureUrl: profile.profilePictureUrl, followersCount: profile.followersCount, mediaCount: profile.mediaCount, username: profile.username, name: profile.name }
          : {}),
      },
      { merge: true },
    );
    await batch.commit();
    await audit(wid, "instagram.token_refreshed", "system", { expiresAt });
    return { result: "refreshed", expiresAt };
  } catch (err) {
    if (err instanceof IgApiError && err.isAuthExpired) {
      await markStatus(wid, "needs_reauth", err.display);
      await audit(wid, "instagram.needs_reauth", "system", { code: err.code ?? null });
      return { result: "needs_reauth", reason: err.display };
    }
    if (err instanceof IgApiError && !err.isRetryable) {
      await markStatus(wid, "error", err.display);
      return { result: "skipped", reason: err.display };
    }
    throw err; // retryable: let the job runner back off and retry
  }
}

/** Workspaces whose tokens expire within `withinDays`. Used by the scheduled refresh. */
export async function listExpiringConnections(withinDays: number): Promise<string[]> {
  const cutoff = Date.now() + withinDays * 24 * 3600 * 1000;
  const q = await adminDb()
    .collection("instagramConnections")
    .where("status", "==", "connected")
    .where("tokenExpiresAt", "<=", cutoff)
    .get();
  return q.docs.map((d) => d.id);
}

export async function findWorkspaceByIgUserId(igUserId: string): Promise<string | null> {
  const q = await adminDb().collection("instagramConnections").where("igUserId", "==", igUserId).limit(1).get();
  return q.docs[0]?.id ?? null;
}
