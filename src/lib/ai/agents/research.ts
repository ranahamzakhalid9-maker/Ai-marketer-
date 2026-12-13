import "server-only";
import { runAgent } from "@/lib/ai/run-agent";
import { ResearchReportSchema, type BusinessProfile, type ResearchReport } from "@/lib/domain";
import { discoverPublicAccount, type PublicAccountSnapshot } from "@/lib/instagram/discovery";
import { getAccessToken } from "@/lib/instagram/store";
import { requireReadyProfile, saveResearch } from "@/lib/brain-store";

const RESEARCH_SYSTEM = `You are a Market Research and Competitor Analysis agent for a small business's Instagram Reels marketing.

Use web search to find REAL, current information about: direct competitors (same product in the same market), their public Instagram handles when verifiable, recurring content themes, relevant industry and audience trends, questions and problems the target audience publicly discusses, and underserved content topics.

Hard rules:
- Only report what you actually found. Every competitor and trend needs a source URL in "sources"/"source". If you cannot verify an Instagram handle, omit it. Never guess handles.
- Use only publicly accessible information. Never claim access to private accounts or competitors' private analytics.
- Do not invent statistics. If you cannot find data, say so in "limitations".
- Prefer competitors in the business's own geography and market when relevant.
- Opportunities must be ORIGINAL angles that fit the business's real products and facts, not copies of competitor posts.
- Write opportunities and audience questions in a form usable as Reel topics.`;

const REFINE_SYSTEM = `You refine a market research report using REAL public Instagram data fetched from Meta's Business Discovery API (recent captions with likes/comments).
Update each competitor's contentThemes, observedStrengths and gaps from the actual captions. Engagement numbers are public like/comment counts only; do not infer reach or views. Keep all prior sources. Add to "limitations" any competitor whose data could not be fetched. Return the complete updated report.`;

export async function runResearch(wid: string, jobRef?: string) {
  const profile = await requireReadyProfile(wid);

  const first = await runAgent({
    workspaceId: wid,
    agent: "market-research",
    system: RESEARCH_SYSTEM,
    input: `Research for this business.\n\nBUSINESS KNOWLEDGE BASE:\n${JSON.stringify(profile)}\n\nFind 4 to 6 relevant competitors, current trends, audience questions and underserved topics.`,
    schema: ResearchReportSchema,
    webSearch: { maxUses: 8 },
    maxTokens: 12000,
    ref: jobRef ? { job: jobRef } : undefined,
  });
  let report: ResearchReport = first.output;

  // Real public data for competitors with verified handles (best effort, honest about failures).
  const discoveryErrors: string[] = [];
  const snapshots: PublicAccountSnapshot[] = [];
  const conn = await getAccessToken(wid).catch(() => null);
  const handles = report.competitors.map((c) => c.instagramHandle).filter((h): h is string => !!h).slice(0, 5);
  if (conn) {
    for (const h of handles) {
      const r = await discoverPublicAccount(conn.token, conn.igUserId, h);
      if ("error" in r) discoveryErrors.push(r.error);
      else snapshots.push(r);
    }
  } else if (handles.length) {
    discoveryErrors.push("Instagram is not connected, so competitor post data could not be fetched.");
  }

  if (snapshots.length) {
    const refined = await runAgent({
      workspaceId: wid,
      agent: "competitor-analysis",
      system: REFINE_SYSTEM,
      input: `REPORT:\n${JSON.stringify(report)}\n\nPUBLIC INSTAGRAM DATA:\n${JSON.stringify(snapshots)}\n\nUNFETCHABLE:\n${JSON.stringify(discoveryErrors)}`,
      schema: ResearchReportSchema,
      maxTokens: 12000,
      ref: jobRef ? { job: jobRef } : undefined,
    });
    report = refined.output;
  }

  const id = await saveResearch(wid, report, { competitorsChecked: snapshots.length, discoveryErrors });
  return { researchId: id, competitors: report.competitors.length, competitorsChecked: snapshots.length };
}

export type { BusinessProfile };
