import "server-only";
import { IG_GRAPH_VERSION, appUrl, requireEnv } from "@/lib/env";

/**
 * Thin, typed client for "Instagram API with Instagram Login".
 * Every failure is surfaced as IgApiError carrying Meta's own message/code so the UI can show the exact issue.
 */

export const REQUIRED_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
  "instagram_business_manage_insights",
] as const;
export const OPTIONAL_SCOPES = ["instagram_business_manage_comments"] as const;
export const REQUESTED_SCOPES = [...REQUIRED_SCOPES, ...OPTIONAL_SCOPES];

const GRAPH = `https://graph.instagram.com`;
const OAUTH_TOKEN = "https://api.instagram.com/oauth/access_token";
const AUTHORIZE = "https://www.instagram.com/oauth/authorize";

export class IgApiError extends Error {
  constructor(
    message: string,
    public readonly httpStatus: number,
    public readonly code?: number,
    public readonly subcode?: number,
    public readonly type?: string,
    public readonly traceId?: string,
  ) {
    super(message);
    this.name = "IgApiError";
  }

  /** Token expired, revoked, or password changed: the user must reconnect. */
  get isAuthExpired(): boolean {
    return this.code === 190 || this.httpStatus === 401;
  }
  /** Temporary conditions worth retrying (rate limit, transient server errors). */
  get isRetryable(): boolean {
    return [1, 2, 4, 17, 32, 341, 613].includes(this.code ?? -1) || this.httpStatus >= 500 || this.httpStatus === 429;
  }
  /** Message with Meta's identifiers, shown verbatim to the user. */
  get display(): string {
    const parts = [this.message];
    if (this.code !== undefined) parts.push(`(code ${this.code}${this.subcode ? `/${this.subcode}` : ""})`);
    if (this.traceId) parts.push(`[trace ${this.traceId}]`);
    return parts.join(" ");
  }
}

async function parse(res: Response): Promise<unknown> {
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body handled below */
  }
  if (res.ok) return json;

  const j = json as {
    error?: { message?: string; code?: number; error_subcode?: number; type?: string; fbtrace_id?: string };
    error_message?: string;
    error_type?: string;
    code?: number;
  } | null;
  if (j?.error) {
    throw new IgApiError(j.error.message ?? "Instagram API error", res.status, j.error.code, j.error.error_subcode, j.error.type, j.error.fbtrace_id);
  }
  if (j?.error_message) {
    throw new IgApiError(j.error_message, res.status, j.code, undefined, j.error_type);
  }
  throw new IgApiError(`Instagram API returned HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ""}`, res.status);
}

export function redirectUri(): string {
  return `${appUrl()}/api/instagram/callback`;
}

export function buildAuthorizeUrl(state: string): string {
  const { INSTAGRAM_APP_ID } = requireEnv("instagram");
  const url = new URL(AUTHORIZE);
  url.searchParams.set("client_id", INSTAGRAM_APP_ID);
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", REQUESTED_SCOPES.join(","));
  url.searchParams.set("state", state);
  return url.toString();
}

export interface ShortLivedToken {
  accessToken: string;
  userId: string;
  permissions: string[];
}

export async function exchangeCode(code: string): Promise<ShortLivedToken> {
  const { INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET } = requireEnv("instagram");
  const form = new URLSearchParams({
    client_id: INSTAGRAM_APP_ID,
    client_secret: INSTAGRAM_APP_SECRET,
    grant_type: "authorization_code",
    redirect_uri: redirectUri(),
    code,
  });
  const json = (await parse(await fetch(OAUTH_TOKEN, { method: "POST", body: form }))) as
    | { access_token: string; user_id: string | number; permissions?: string | string[] }
    | { data: { access_token: string; user_id: string | number; permissions?: string | string[] }[] };

  const row = "data" in json ? json.data[0] : json;
  if (!row?.access_token) throw new IgApiError("Instagram did not return an access token", 502);
  const perms = Array.isArray(row.permissions) ? row.permissions : (row.permissions ?? "").split(",");
  return { accessToken: row.access_token, userId: String(row.user_id), permissions: perms.map((p) => p.trim()).filter(Boolean) };
}

export interface LongLivedToken {
  accessToken: string;
  expiresInSec: number;
}

export async function toLongLived(shortToken: string): Promise<LongLivedToken> {
  const { INSTAGRAM_APP_SECRET } = requireEnv("instagram");
  const url = new URL(`${GRAPH}/access_token`);
  url.searchParams.set("grant_type", "ig_exchange_token");
  url.searchParams.set("client_secret", INSTAGRAM_APP_SECRET);
  url.searchParams.set("access_token", shortToken);
  const j = (await parse(await fetch(url))) as { access_token: string; expires_in: number };
  return { accessToken: j.access_token, expiresInSec: j.expires_in };
}

/** Token must be at least 24h old and unexpired (Meta rule), otherwise Meta returns an error we surface. */
export async function refreshLongLived(token: string): Promise<LongLivedToken> {
  const url = new URL(`${GRAPH}/refresh_access_token`);
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", token);
  const j = (await parse(await fetch(url))) as { access_token: string; expires_in: number };
  return { accessToken: j.access_token, expiresInSec: j.expires_in };
}

export interface IgProfile {
  userId: string;
  username: string;
  name: string | null;
  accountType: string | null;
  profilePictureUrl: string | null;
  followersCount: number | null;
  mediaCount: number | null;
}

export async function fetchProfile(token: string): Promise<IgProfile> {
  const url = new URL(`${GRAPH}/${IG_GRAPH_VERSION}/me`);
  url.searchParams.set("fields", "user_id,username,name,account_type,profile_picture_url,followers_count,media_count");
  url.searchParams.set("access_token", token);
  const j = (await parse(await fetch(url))) as {
    user_id?: string | number;
    id?: string;
    username: string;
    name?: string;
    account_type?: string;
    profile_picture_url?: string;
    followers_count?: number;
    media_count?: number;
  };
  return {
    userId: String(j.user_id ?? j.id),
    username: j.username,
    name: j.name ?? null,
    accountType: j.account_type ?? null,
    profilePictureUrl: j.profile_picture_url ?? null,
    followersCount: j.followers_count ?? null,
    mediaCount: j.media_count ?? null,
  };
}

/** Compare what Meta granted against what the product needs. */
export function evaluateScopes(granted: string[]) {
  const set = new Set(granted);
  const missing = REQUIRED_SCOPES.filter((s) => !set.has(s));
  return {
    missing,
    canPublish: set.has("instagram_business_content_publish"),
    canReadInsights: set.has("instagram_business_manage_insights"),
  };
}

/** Publishing and insights are only available on Professional accounts. */
export function accountEligibilityIssue(accountType: string | null): string | null {
  if (accountType === "BUSINESS" || accountType === "MEDIA_CREATOR") return null;
  if (accountType === "PERSONAL") {
    return "This Instagram account is a Personal account. Switch it to a Business or Creator (Professional) account in Instagram settings, then reconnect.";
  }
  return `Instagram reported account type "${accountType ?? "unknown"}", which cannot be used for publishing. A Business or Creator account is required.`;
}
