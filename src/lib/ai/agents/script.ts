import "server-only";
import { runAgent } from "@/lib/ai/run-agent";
import { QualitySchema, ScriptSchema, authorisedContact, type Script } from "@/lib/domain";
import { latestLearning, latestStrategy, requireReadyProfile } from "@/lib/brain-store";
import { getReel, updateReel, type QualityIssue } from "@/lib/reels";
import { assetsCol, type AssetDoc } from "@/lib/assets";
import { deterministicChecks } from "@/lib/compliance";

const SYSTEM = `You are the Reel Script agent for an Instagram Reels marketing department. You write complete, production-ready, ORIGINAL Reel scripts for one idea.

Rules:
- Facts: use ONLY facts, products, prices and offers in the knowledge base. If a price is not stated, do not mention any price. Never invent discounts, certifications, health claims, testimonials, statistics or specifications.
- Hook: the first scene's voiceoverLine must be the attention-grabbing hook, matching the requested hookType, in the first 2 seconds.
- Length: 6 to 9 scenes is typical; total 20 to 45 seconds. Each scene has one voiceover line (spoken, natural, in the brand's language and voice), short on-screen text (max 6 words), and a visualPrompt for an AI video model: concrete, cinematic, vertical 9:16, NO text, NO logos, NO watermarks, NO real people's likenesses or celebrities. Describe motion and camera.
- Product fidelity: whenever a specific product appears on screen and an uploaded brand photo of it exists in BRAND ASSETS, set usesBrandAsset to that asset's id so the real product is animated. If no photo exists, depict only generic scenes (ingredients, process, environment, hands, lifestyle), never a made-up product package.
- Contact details: only use the AUTHORISED CONTACT values given, and only on the surface listed (REEL text vs CAPTION). If none are authorised, write a call to action that says how to order using the knowledge base's ordering instructions without any number, link or handle.
- Caption: hook line, value, clear call to action, hashtags separate in the hashtags array (5 to 12, relevant, mix of niche and broad, no banned or spammy tags). Under 2,200 characters.
- claimsMade: list every factual claim in the script so it can be verified.
- Language: write in the content language(s) the owner chose. Roman Urdu uses Latin letters.
- If LEARNING guidance exists, apply its why-it-worked principles, but the script must be a fresh concept, not a rewrite of an earlier Reel.`;

const QUALITY_SYSTEM = `You are a strict Quality Check agent. Review a Reel script against the business knowledge base and platform rules.

Mark pass=false if ANY blocker exists. Blockers: any factual claim, product attribute, price, offer, certification, statistic or testimonial not present in the knowledge base; health or medical claims; guaranteed results; misleading or exaggerated claims; content in the owner's avoid list; contact details not authorised for their surface; copyrighted characters, brands or celebrities; likely platform-rule violations (spam, engagement bait, misleading).
Warnings: weak hook, unclear call to action, off-brand voice, too long, repetitive. Give a concrete fix for each issue. Be specific and verify each item in claimsMade.`;

export async function writeScript(wid: string, reelId: string, jobRef?: string): Promise<{ pass: boolean; issues: QualityIssue[] }> {
  const profile = await requireReadyProfile(wid);
  const reel = await getReel(wid, reelId);
  if (!reel) throw new Error("Reel not found");
  const [strategy, learning, assetSnap] = await Promise.all([latestStrategy(wid), latestLearning(wid), assetsCol(wid).get()]);
  if (!strategy) throw new Error("No marketing strategy exists yet. Run the strategy agent first.");
  const assets = assetSnap.docs.map((d) => ({ id: d.id, ...(d.data() as AssetDoc) })).filter((a) => a.kind === "product_photo" || a.kind === "logo").map((a) => ({ id: a.id, kind: a.kind, name: a.name }));

  await updateReel(wid, reelId, { status: "scripting", error: null });
  const { output: script } = await runAgent({
    workspaceId: wid,
    agent: "reel-script",
    system: SYSTEM,
    input: `IDEA:\n${JSON.stringify(reel.idea)}\n\nKNOWLEDGE BASE:\n${JSON.stringify(profile)}\n\nSTRATEGY (voice, pillars, avoid):\n${JSON.stringify(strategy.data)}\n\nBRAND ASSETS:\n${JSON.stringify(assets)}\n\nAUTHORISED CONTACT for REEL text: ${JSON.stringify(authorisedContact(profile, "reel"))}\nAUTHORISED CONTACT for CAPTION: ${JSON.stringify(authorisedContact(profile, "caption"))}\n\nLEARNING GUIDANCE:\n${learning ? JSON.stringify({ guidance: learning.data.guidanceForNextReels, winning: learning.data.winningPatterns }) : "None yet."}`,
    schema: ScriptSchema,
    maxTokens: 6000,
    ref: { reel: reelId, ...(jobRef ? { job: jobRef } : {}) },
  });

  // Reject unknown brand asset ids instead of silently producing the wrong visual.
  const validIds = new Set(assets.map((a) => a.id));
  for (const s of script.scenes) if (s.usesBrandAsset && !validIds.has(s.usesBrandAsset)) s.usesBrandAsset = undefined;

  const quality = await reviewScript(wid, script, reelId, jobRef);
  await updateReel(wid, reelId, { script, quality, status: quality.pass ? "producing" : "needs_review" });
  return quality;
}

export async function reviewScript(wid: string, script: Script, reelId: string, jobRef?: string): Promise<{ pass: boolean; issues: QualityIssue[] }> {
  const profile = await requireReadyProfile(wid);
  const det = deterministicChecks(script, profile);
  const { output } = await runAgent({
    workspaceId: wid,
    agent: "quality-check",
    system: QUALITY_SYSTEM,
    input: `SCRIPT:\n${JSON.stringify(script)}\n\nKNOWLEDGE BASE:\n${JSON.stringify(profile)}\n\nAUTHORISED CONTACT for REEL: ${JSON.stringify(authorisedContact(profile, "reel"))}\nAUTHORISED CONTACT for CAPTION: ${JSON.stringify(authorisedContact(profile, "caption"))}`,
    schema: QualitySchema,
    maxTokens: 3000,
    ref: { reel: reelId, ...(jobRef ? { job: jobRef } : {}) },
  });
  const issues = [...det, ...output.issues];
  return { pass: !issues.some((i) => i.severity === "blocker") && output.pass, issues };
}
