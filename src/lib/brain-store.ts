import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { ResearchReportSchema, StrategySchema, LearningSchema, completeness, type BusinessProfile, type Learning, type ResearchReport, type Strategy } from "@/lib/domain";
import { getProfile } from "@/lib/business";

const base = (wid: string) => `workspaces/${wid}`;

export class NotReadyError extends Error {
  constructor(public readonly gaps: string[]) {
    super(`The AI does not know enough about your business yet. Still missing: ${gaps.join(", ")}. Finish onboarding or fill these in Brand Knowledge.`);
    this.name = "NotReadyError";
  }
}

/** Every content-producing agent calls this first: no profile, no content. */
export async function requireReadyProfile(wid: string): Promise<BusinessProfile> {
  const p = await getProfile(wid);
  const c = completeness(p);
  if (!c.ready) throw new NotReadyError(c.gaps);
  return p;
}

export interface Stored<T> {
  id: string;
  createdAt: number;
  data: T;
}

export async function saveResearch(wid: string, report: ResearchReport, meta: { competitorsChecked: number; discoveryErrors: string[] }) {
  const ref = adminDb().collection(`${base(wid)}/research`).doc();
  await ref.set({ createdAt: Date.now(), report, ...meta });
  return ref.id;
}
export async function latestResearch(wid: string): Promise<(Stored<ResearchReport> & { discoveryErrors: string[] }) | null> {
  const q = await adminDb().collection(`${base(wid)}/research`).orderBy("createdAt", "desc").limit(1).get();
  const d = q.docs[0];
  if (!d) return null;
  const parsed = ResearchReportSchema.safeParse(d.data().report);
  return parsed.success ? { id: d.id, createdAt: d.data().createdAt, data: parsed.data, discoveryErrors: d.data().discoveryErrors ?? [] } : null;
}

export async function saveStrategy(wid: string, s: Strategy, basis: { researchId: string | null; learningId: string | null }) {
  const col = adminDb().collection(`${base(wid)}/strategies`);
  const prev = await col.orderBy("version", "desc").limit(1).get();
  const version = ((prev.docs[0]?.data().version as number | undefined) ?? 0) + 1;
  const ref = col.doc();
  await ref.set({ version, createdAt: Date.now(), strategy: s, ...basis });
  return { id: ref.id, version };
}
export async function latestStrategy(wid: string): Promise<(Stored<Strategy> & { version: number }) | null> {
  const q = await adminDb().collection(`${base(wid)}/strategies`).orderBy("version", "desc").limit(1).get();
  const d = q.docs[0];
  if (!d) return null;
  const parsed = StrategySchema.safeParse(d.data().strategy);
  return parsed.success ? { id: d.id, createdAt: d.data().createdAt, version: d.data().version, data: parsed.data } : null;
}

export async function saveLearning(wid: string, l: Learning, meta: { reelsAnalysed: number }) {
  const ref = adminDb().collection(`${base(wid)}/learnings`).doc();
  await ref.set({ createdAt: Date.now(), learning: l, ...meta });
  return ref.id;
}
export async function latestLearning(wid: string): Promise<(Stored<Learning> & { reelsAnalysed: number }) | null> {
  const q = await adminDb().collection(`${base(wid)}/learnings`).orderBy("createdAt", "desc").limit(1).get();
  const d = q.docs[0];
  if (!d) return null;
  const parsed = LearningSchema.safeParse(d.data().learning);
  return parsed.success ? { id: d.id, createdAt: d.data().createdAt, data: parsed.data, reelsAnalysed: d.data().reelsAnalysed ?? 0 } : null;
}
