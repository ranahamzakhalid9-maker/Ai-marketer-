import "server-only";
import { IG_GRAPH_VERSION } from "@/lib/env";
import { IgApiError } from "./api";

export interface PublicAccountSnapshot {
  handle: string;
  followers: number | null;
  mediaCount: number | null;
  recent: { caption: string; type: string; likes: number | null; comments: number | null; at: string; permalink: string }[];
}

/**
 * Business Discovery: Meta's official way to read PUBLIC data of other Business/Creator accounts.
 * Private accounts, personal accounts and competitor analytics are not available and never claimed.
 * Returns a reason string instead of throwing so the research report can state the limitation.
 */
export async function discoverPublicAccount(token: string, myIgUserId: string, handle: string): Promise<PublicAccountSnapshot | { error: string }> {
  const clean = handle.replace(/^@/, "").trim();
  if (!/^[A-Za-z0-9._]{1,30}$/.test(clean)) return { error: `"${handle}" is not a valid Instagram username` };
  const fields = `business_discovery.username(${clean}){followers_count,media_count,media.limit(12){caption,media_type,like_count,comments_count,timestamp,permalink}}`;
  const url = new URL(`https://graph.instagram.com/${IG_GRAPH_VERSION}/${myIgUserId}`);
  url.searchParams.set("fields", fields);
  url.searchParams.set("access_token", token);
  try {
    const res = await fetch(url);
    const j = (await res.json()) as {
      error?: { message: string; code?: number };
      business_discovery?: { followers_count?: number; media_count?: number; media?: { data: { caption?: string; media_type: string; like_count?: number; comments_count?: number; timestamp: string; permalink: string }[] } };
    };
    if (!res.ok || j.error) return { error: `@${clean}: ${j.error?.message ?? `HTTP ${res.status}`}` };
    const bd = j.business_discovery;
    if (!bd) return { error: `@${clean}: no public business data returned` };
    return {
      handle: clean,
      followers: bd.followers_count ?? null,
      mediaCount: bd.media_count ?? null,
      recent: (bd.media?.data ?? []).map((m) => ({ caption: (m.caption ?? "").slice(0, 300), type: m.media_type, likes: m.like_count ?? null, comments: m.comments_count ?? null, at: m.timestamp, permalink: m.permalink })),
    };
  } catch (e) {
    return { error: `@${clean}: ${e instanceof IgApiError ? e.display : e instanceof Error ? e.message : "request failed"}` };
  }
}
