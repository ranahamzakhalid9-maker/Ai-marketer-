import { requireUser } from "@/lib/auth/session";
import { getOnboarding, getProfile } from "@/lib/business";
import { completeness } from "@/lib/domain";
import { getSummary } from "@/lib/instagram/store";
import { PageHeader } from "@/components/ui";
import { Chat } from "./chat";

export const metadata = { title: "Onboarding" };

export default async function OnboardingPage() {
  const user = await requireUser();
  const [ob, profile, ig] = await Promise.all([getOnboarding(user.workspaceId), getProfile(user.workspaceId), getSummary(user.workspaceId)]);
  const c = completeness(profile);
  return (
    <>
      <PageHeader
        title="Meet your AI Marketing Manager"
        subtitle="Tell it about your business once. It asks follow-up questions, builds your knowledge base and never invents facts."
      />
      {ig.status !== "connected" && (
        <p className="mb-6 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn">
          Instagram is not connected yet. You can onboard now, but publishing and analytics need a connected account (Settings).
        </p>
      )}
      <Chat initialMessages={ob.messages} initialPct={c.pct} initialGaps={c.gaps} />
    </>
  );
}
