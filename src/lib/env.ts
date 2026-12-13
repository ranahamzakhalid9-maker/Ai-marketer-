import "server-only";

/**
 * Server environment access. Nothing here is ever imported by client code.
 * Each feature asks only for the variables it needs, so a missing Meta key
 * never breaks Firebase login and vice versa, and the UI can show the exact
 * missing variable instead of failing silently.
 */

export class EnvError extends Error {
  constructor(public readonly missing: string[], public readonly feature: string) {
    super(`Missing environment variables for ${feature}: ${missing.join(", ")}`);
    this.name = "EnvError";
  }
}

const GROUPS = {
  app: ["APP_URL"],
  firebaseAdmin: ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"],
  firebaseClient: [
    "NEXT_PUBLIC_FIREBASE_API_KEY",
    "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
    "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
    "NEXT_PUBLIC_FIREBASE_APP_ID",
  ],
  encryption: ["TOKEN_ENCRYPTION_KEY"],
  instagram: ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"],
  inngest: ["INNGEST_EVENT_KEY", "INNGEST_SIGNING_KEY"],
  anthropic: ["ANTHROPIC_API_KEY"],
} as const;

export type EnvGroup = keyof typeof GROUPS;

export function missingVars(group: EnvGroup): string[] {
  return GROUPS[group].filter((k) => !process.env[k]?.trim());
}

export function requireEnv<K extends EnvGroup>(group: K): Record<(typeof GROUPS)[K][number], string> {
  const missing = missingVars(group);
  if (missing.length) throw new EnvError(missing, group);
  const out: Record<string, string> = {};
  for (const k of GROUPS[group]) out[k] = process.env[k]!.trim();
  return out as Record<(typeof GROUPS)[K][number], string>;
}

/** Status of every group, for the Settings > Configuration check. Never returns values. */
export function envReport(): { group: EnvGroup; ok: boolean; missing: string[] }[] {
  return (Object.keys(GROUPS) as EnvGroup[]).map((group) => {
    const missing = missingVars(group);
    return { group, ok: missing.length === 0, missing };
  });
}

export function appUrl(): string {
  return requireEnv("app").APP_URL.replace(/\/+$/, "");
}

export const IG_GRAPH_VERSION = process.env.INSTAGRAM_GRAPH_VERSION?.trim() || "v23.0";
