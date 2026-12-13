import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { BusinessProfileSchema, mergeProfile, type BusinessProfile } from "@/lib/domain";

const ref = (wid: string) => adminDb().doc(`workspaces/${wid}/business/profile`);

export async function getProfile(wid: string): Promise<BusinessProfile> {
  const s = await ref(wid).get();
  const parsed = BusinessProfileSchema.safeParse(s.data()?.profile ?? {});
  return parsed.success ? parsed.data : {};
}

export async function patchProfile(wid: string, patch: BusinessProfile): Promise<BusinessProfile> {
  return adminDb().runTransaction(async (tx) => {
    const s = await tx.get(ref(wid));
    const current = BusinessProfileSchema.parse(s.data()?.profile ?? {});
    const next = mergeProfile(current, patch);
    tx.set(ref(wid), { profile: next, updatedAt: Date.now() }, { merge: true });
    return next;
  });
}

/** Full replacement from the Knowledge Base editor (user edits are authoritative, including deletions). */
export async function replaceProfile(wid: string, profile: BusinessProfile): Promise<void> {
  await ref(wid).set({ profile, updatedAt: Date.now() });
}

export interface OnboardingMessage {
  role: "user" | "assistant";
  content: string;
  at: number;
}
const obRef = (wid: string) => adminDb().doc(`workspaces/${wid}/business/onboarding`);

export async function getOnboarding(wid: string): Promise<{ messages: OnboardingMessage[]; completed: boolean }> {
  const s = await obRef(wid).get();
  const d = s.data() as { messages?: OnboardingMessage[]; completed?: boolean } | undefined;
  return { messages: d?.messages ?? [], completed: d?.completed ?? false };
}

export async function saveOnboarding(wid: string, messages: OnboardingMessage[], completed: boolean) {
  await obRef(wid).set({ messages, completed, updatedAt: Date.now() });
}
