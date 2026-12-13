import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getProfile } from "@/lib/business";
import { assetsCol, type AssetDoc } from "@/lib/assets";
import { completeness } from "@/lib/domain";
import { PageHeader, buttonClass } from "@/components/ui";
import { Editor } from "./editor";
import { AssetsPanel } from "./assets-panel";

export const metadata = { title: "Brand Knowledge" };

export default async function KnowledgePage() {
  const user = await requireUser();
  const [profile, assetSnap] = await Promise.all([getProfile(user.workspaceId), assetsCol(user.workspaceId).orderBy("createdAt", "desc").get()]);
  const assets = assetSnap.docs.map((d) => ({ id: d.id, ...(d.data() as AssetDoc) }));
  const c = completeness(profile);
  return (
    <>
      <PageHeader
        title="Brand Knowledge Base"
        subtitle="Everything the AI is allowed to say about your business. It reads this before every Reel and never goes beyond it."
        action={
          <Link href="/onboarding" className={buttonClass("ghost")}>
            Continue onboarding chat
          </Link>
        }
      />
      <div className="space-y-10">
        <Editor initial={profile} initialGaps={c.gaps} />
        <AssetsPanel assets={assets.map((a) => ({ id: a.id, kind: a.kind, name: a.name, size: a.size, licenseConfirmed: !!a.licenseConfirmed }))} />
      </div>
    </>
  );
}
