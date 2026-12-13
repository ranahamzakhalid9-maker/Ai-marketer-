/**
 * Firestore data model (tenant isolated: everything lives under workspaces/{workspaceId}
 * except server-only secret documents, which clients can never read).
 *
 * workspaceId === Firebase uid today (one owner per workspace). All code goes through
 * `workspaceId` so teams can be added later without touching call sites.
 *
 * workspaces/{wid}                              Workspace            (client read)
 * workspaces/{wid}/integrations/instagram       InstagramSummary     (client read, server write)
 * workspaces/{wid}/auditLogs/{id}               AuditLog             (client read, server write)
 * workspaces/{wid}/jobs/{jobId}                 JobRecord            (Phase 4+, idempotency + status)
 * workspaces/{wid}/business/*                   Business knowledge   (Phase 3)
 * workspaces/{wid}/reels/*, performance/*       Content + analytics  (Phase 5-7)
 *
 * instagramConnections/{wid}                    InstagramSecret      (SERVER ONLY, encrypted token)
 * oauthStates/{nonce}                           OAuthState           (SERVER ONLY, single use)
 */

export interface Workspace {
  ownerUid: string;
  email: string | null;
  displayName: string | null;
  createdAt: number;
  automationPaused: boolean;
}

export type InstagramStatus =
  | "disconnected"
  | "connected"
  | "needs_reauth" // token expired/revoked: user must reconnect
  | "error";

export interface InstagramSummary {
  status: InstagramStatus;
  igUserId: string | null;
  username: string | null;
  name: string | null;
  accountType: string | null; // BUSINESS | MEDIA_CREATOR | PERSONAL
  profilePictureUrl: string | null;
  followersCount: number | null;
  mediaCount: number | null;
  grantedScopes: string[];
  missingScopes: string[];
  canPublish: boolean;
  canReadInsights: boolean;
  tokenExpiresAt: number | null;
  lastRefreshedAt: number | null;
  connectedAt: number | null;
  /** Exact, user-visible description of the last problem, straight from Meta where possible. */
  lastError: string | null;
  updatedAt: number;
}

export interface InstagramSecret {
  workspaceId: string;
  igUserId: string;
  /** AES-256-GCM, see lib/crypto.ts */
  accessTokenEnc: string;
  tokenIssuedAt: number;
  tokenExpiresAt: number;
  status: InstagramStatus;
  updatedAt: number;
}

export interface OAuthState {
  workspaceId: string;
  createdAt: number;
  expiresAt: number;
}

export interface AuditLog {
  action: string;
  actor: "user" | "system" | "agent";
  meta: Record<string, string | number | boolean | null>;
  at: number;
}
