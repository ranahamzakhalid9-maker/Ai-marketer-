import { z } from "zod";

/**
 * Shared domain schemas. Used three ways: validating AI output, validating API input,
 * and (via z.toJSONSchema) describing structured output to the model.
 */

export const CONTACT_FIELDS = ["whatsapp", "phone", "website", "instagram", "address", "email"] as const;
export type ContactField = (typeof CONTACT_FIELDS)[number];

export const OBJECTIVES = ["increase_sales", "generate_leads", "brand_awareness", "grow_followers", "engagement", "promote_products", "website_traffic"] as const;
export const CONTENT_TYPES = [
  "educational",
  "promotional",
  "storytelling",
  "product_demo",
  "problem_solution",
  "behind_the_scenes",
  "informational",
  "trend_based",
] as const;

export const ProductSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  variations: z.array(z.string()).optional(),
  /** Free text exactly as the owner stated it, e.g. "Rs 2,400 per kg". Never invented. */
  price: z.string().optional(),
  sellingPoints: z.array(z.string()).optional(),
});
export type Product = z.infer<typeof ProductSchema>;

export const BusinessProfileSchema = z.object({
  businessName: z.string().optional(),
  category: z.string().optional(),
  description: z.string().optional(),
  products: z.array(ProductSchema).optional(),
  usp: z.string().optional(),
  sellingPoints: z.array(z.string()).optional(),
  location: z.string().optional(),
  deliveryCoverage: z.string().optional(),
  website: z.string().optional(),
  onlineStore: z.string().optional(),
  history: z.string().optional(),
  positioning: z.string().optional(),
  audience: z
    .object({
      targetCustomers: z.string().optional(),
      demographics: z.string().optional(),
      interests: z.array(z.string()).optional(),
      problems: z.array(z.string()).optional(),
      motivations: z.array(z.string()).optional(),
      objections: z.array(z.string()).optional(),
      languages: z.array(z.string()).optional(),
      geoTarget: z.string().optional(),
    })
    .optional(),
  brand: z
    .object({
      personality: z.string().optional(),
      voice: z.string().optional(),
      contentStyle: z.string().optional(),
      colors: z.array(z.string()).optional(),
      fonts: z.array(z.string()).optional(),
      guidelines: z.string().optional(),
      /** Claims, tones or topics the AI must never use. */
      avoid: z.array(z.string()).optional(),
    })
    .optional(),
  objectives: z.array(z.enum(OBJECTIVES)).optional(),
  contentPreferences: z.array(z.enum(CONTENT_TYPES)).optional(),
  contact: z
    .object({
      whatsapp: z.string().optional(),
      phone: z.string().optional(),
      website: z.string().optional(),
      instagram: z.string().optional(),
      address: z.string().optional(),
      email: z.string().optional(),
      orderingInstructions: z.string().optional(),
      ctaPreferences: z.string().optional(),
      /** Explicit authorisation: only fields listed here may ever be shown. */
      allowedInReels: z.array(z.enum(CONTACT_FIELDS)).optional(),
      allowedInCaptions: z.array(z.enum(CONTACT_FIELDS)).optional(),
      /** True once the owner has actually answered the contact question (even if the answer is "none"). */
      consentAnswered: z.boolean().optional(),
    })
    .optional(),
});
export type BusinessProfile = z.infer<typeof BusinessProfileSchema>;

/** Deterministic completeness check: which facts the AI still needs before it may create content. */
export function profileGaps(p: BusinessProfile): string[] {
  const gaps: string[] = [];
  if (!p.businessName) gaps.push("business name");
  if (!p.category) gaps.push("business category");
  if (!p.products?.length) gaps.push("at least one product or service");
  else if (p.products.every((x) => !x.description)) gaps.push("product descriptions");
  if (!p.usp && !p.sellingPoints?.length) gaps.push("unique selling point / main selling points");
  if (!p.location) gaps.push("business location");
  if (!p.audience?.targetCustomers) gaps.push("target customers");
  if (!p.audience?.problems?.length && !p.audience?.motivations?.length) gaps.push("customer problems or buying motivations");
  if (!p.audience?.languages?.length) gaps.push("preferred content language");
  if (!p.brand?.voice && !p.brand?.personality) gaps.push("brand voice / personality");
  if (!p.objectives?.length) gaps.push("marketing objectives");
  if (!p.contentPreferences?.length) gaps.push("preferred content styles");
  if (!p.contact?.consentAnswered) gaps.push("which contact details may appear publicly");
  return gaps;
}

export const completeness = (p: BusinessProfile) => {
  const gaps = profileGaps(p);
  return { gaps, ready: gaps.length === 0, pct: Math.round(((12 - gaps.length) / 12) * 100) };
};

/** Contact details the owner explicitly authorised for a surface. Anything else is never returned. */
export function authorisedContact(p: BusinessProfile, surface: "reel" | "caption"): Partial<Record<ContactField, string>> {
  const allowed = (surface === "reel" ? p.contact?.allowedInReels : p.contact?.allowedInCaptions) ?? [];
  const out: Partial<Record<ContactField, string>> = {};
  for (const f of allowed) {
    const v = p.contact?.[f];
    if (v) out[f] = v;
  }
  return out;
}

/** Merge an AI/user patch into the stored profile. Lists are unioned, products merge by name, scalars overwrite. */
export function mergeProfile(base: BusinessProfile, patch: BusinessProfile): BusinessProfile {
  const out: Record<string, unknown> = { ...base };
  for (const [k, pv] of Object.entries(patch)) {
    if (pv === undefined || pv === null || pv === "") continue;
    const bv = (base as Record<string, unknown>)[k];
    if (k === "products" && Array.isArray(pv)) {
      const map = new Map<string, Product>();
      for (const p of (bv as Product[] | undefined) ?? []) map.set(p.name.trim().toLowerCase(), p);
      for (const p of pv as Product[]) {
        const key = p.name.trim().toLowerCase();
        const prev = map.get(key);
        map.set(key, prev ? (mergeProfile(prev as BusinessProfile, p as BusinessProfile) as Product) : p);
      }
      out[k] = [...map.values()];
    } else if (Array.isArray(pv)) {
      out[k] = [...new Set([...((bv as unknown[]) ?? []), ...pv])];
    } else if (typeof pv === "object") {
      out[k] = mergeProfile((bv as BusinessProfile) ?? {}, pv as BusinessProfile);
    } else {
      out[k] = pv;
    }
  }
  return out as BusinessProfile;
}

/* ---------- Strategy / content ---------- */

export const HOOK_TYPES = ["question", "bold_claim", "problem_agitation", "curiosity_gap", "story_open", "myth_busting", "how_to", "before_after", "statistic_from_source"] as const;
export const VIDEO_FORMATS = ["talking_voiceover", "product_showcase", "step_by_step", "storytelling", "listicle", "problem_solution", "behind_the_scenes"] as const;

export const StrategySchema = z.object({
  positioning: z.string(),
  targetAudience: z.string(),
  pillars: z.array(z.object({ name: z.string(), purpose: z.string(), contentTypes: z.array(z.enum(CONTENT_TYPES)), weight: z.number().min(0).max(1) })).min(2),
  formats: z.array(z.enum(VIDEO_FORMATS)).min(1),
  objectives: z.array(z.string()),
  postingFrequency: z.object({ reelsPerWeek: z.number().int().min(1).max(21), rationale: z.string() }),
  productPriorities: z.array(z.object({ product: z.string(), priority: z.number().int().min(1).max(5), reason: z.string() })),
  communicationStyle: z.string(),
  conversionStrategy: z.string(),
  testingPlan: z.array(z.object({ variable: z.string(), hypothesis: z.string(), variants: z.array(z.string()) })).min(1),
  avoid: z.array(z.string()),
});
export type Strategy = z.infer<typeof StrategySchema>;

export const ResearchReportSchema = z.object({
  summary: z.string(),
  competitors: z.array(
    z.object({
      name: z.string(),
      instagramHandle: z.string().optional(),
      url: z.string().optional(),
      whatTheyDo: z.string(),
      contentThemes: z.array(z.string()),
      observedStrengths: z.array(z.string()),
      gaps: z.array(z.string()),
      sources: z.array(z.string()),
    }),
  ),
  trends: z.array(z.object({ trend: z.string(), relevance: z.string(), source: z.string().optional() })),
  audienceQuestions: z.array(z.string()),
  commonProblems: z.array(z.string()),
  underservedTopics: z.array(z.string()),
  opportunities: z.array(z.object({ title: z.string(), angle: z.string(), pillar: z.string().optional() })),
  limitations: z.array(z.string()),
});
export type ResearchReport = z.infer<typeof ResearchReportSchema>;

export const IdeaSchema = z.object({
  topic: z.string(),
  pillar: z.string(),
  objective: z.string(),
  hookType: z.enum(HOOK_TYPES),
  format: z.enum(VIDEO_FORMATS),
  product: z.string().optional(),
  targetAudience: z.string(),
  angle: z.string(),
  whyNow: z.string(),
  experiment: z.string().optional(),
});
export type Idea = z.infer<typeof IdeaSchema>;

export const ScriptSchema = z.object({
  hook: z.string(),
  voiceover: z.string(),
  scenes: z
    .array(
      z.object({
        index: z.number().int().min(1),
        durationSec: z.number().min(2).max(10),
        voiceoverLine: z.string(),
        onScreenText: z.string(),
        visualPrompt: z.string(),
        usesBrandAsset: z.string().optional(),
      }),
    )
    .min(3)
    .max(10),
  callToAction: z.string(),
  caption: z.string(),
  hashtags: z.array(z.string()).min(3).max(15),
  coverText: z.string(),
  coverPrompt: z.string(),
  /** Every factual claim made, so the quality check can verify it against the knowledge base. */
  claimsMade: z.array(z.string()),
});
export type Script = z.infer<typeof ScriptSchema>;

export const QualitySchema = z.object({
  pass: z.boolean(),
  issues: z.array(z.object({ severity: z.enum(["blocker", "warning"]), problem: z.string(), fix: z.string().optional() })),
});

export const LearningSchema = z.object({
  summary: z.string(),
  confidence: z.enum(["insufficient_data", "low", "medium", "high"]),
  winningPatterns: z.array(z.object({ pattern: z.string(), evidence: z.string(), why: z.string() })),
  weakPatterns: z.array(z.object({ pattern: z.string(), evidence: z.string(), why: z.string() })),
  experimentsToRun: z.array(z.object({ variable: z.string(), hypothesis: z.string() })),
  pillarAdjustments: z.array(z.object({ pillar: z.string(), change: z.enum(["increase", "decrease", "keep"]), reason: z.string() })),
  guidanceForNextReels: z.array(z.string()),
  caveats: z.array(z.string()),
});
export type Learning = z.infer<typeof LearningSchema>;

/* ---------- Reels / automation ---------- */

export type ReelStatus =
  | "idea"
  | "scripting"
  | "producing"
  | "needs_review" // quality check or provider problem: waits for a human
  | "awaiting_approval"
  | "ready"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed"
  | "rejected";

export const AutomationSettingsSchema = z.object({
  autoPublish: z.boolean(),
  approvalRequired: z.boolean(),
  maxReelsPerDay: z.number().int().min(1).max(10),
  preferredDays: z.array(z.number().int().min(0).max(6)).min(1), // 0 = Sunday
  preferredTimes: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).min(1),
  timezone: z.string().min(1),
  avoidCategories: z.array(z.string()),
  monthlySpendLimitUsd: z.number().min(0).max(100000),
  autoResearch: z.boolean(),
  autoGenerate: z.boolean(),
  /** Collect Instagram insights and run the learning analysis automatically (read-only, no content is published). */
  autoAnalytics: z.boolean(),
  /** Re-plan strategy automatically when the learning analysis reaches medium/high confidence. */
  autoOptimize: z.boolean(),
  /** How many finished, unpublished Reels to keep in the pipeline. */
  bufferTarget: z.number().int().min(0).max(14),
});
export type AutomationSettings = z.infer<typeof AutomationSettingsSchema>;

export const DEFAULT_AUTOMATION: AutomationSettings = {
  autoPublish: false,
  approvalRequired: true,
  maxReelsPerDay: 1,
  preferredDays: [1, 2, 3, 4, 5],
  preferredTimes: ["19:00"],
  timezone: "UTC",
  avoidCategories: [],
  monthlySpendLimitUsd: 25,
  autoResearch: false,
  autoGenerate: false,
  autoAnalytics: true,
  autoOptimize: false,
  bufferTarget: 3,
};
