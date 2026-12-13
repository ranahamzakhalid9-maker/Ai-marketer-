import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getReel } from "@/lib/reels";
import { signedRead } from "@/lib/storage";
import { PageHeader } from "@/components/ui";
import { ReelStatusBadge } from "@/components/reel-status";
import { ReelPanel } from "./panel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reel" };

export default async function ReelPage({ params }: { params: Promise<{ id: string }> }) {
  const { workspaceId: wid } = await requireUser();
  const { id } = await params;
  const reel = await getReel(wid, id);
  if (!reel) notFound();
  let videoUrl: string | null = null;
  let coverUrl: string | null = null;
  try {
    if (reel.assets?.videoPath) videoUrl = await signedRead(reel.assets.videoPath, 2);
    if (reel.assets?.coverPath) coverUrl = await signedRead(reel.assets.coverPath, 2);
  } catch {
    /* preview is optional; storage errors must not hide the script */
  }
  return (
    <>
      <Link href="/studio" className="mb-4 inline-block text-sm text-muted hover:text-text">
        ← Content Studio
      </Link>
      <PageHeader title={reel.idea.topic} subtitle={`${reel.idea.pillar} · ${reel.idea.hookType.replace(/_/g, " ")} · ${reel.idea.format.replace(/_/g, " ")}`} action={<ReelStatusBadge status={reel.status} />} />
      <ReelPanel
        id={id}
        status={reel.status}
        idea={reel.idea}
        script={reel.script ?? null}
        quality={reel.quality ?? null}
        error={reel.error ?? null}
        scheduledFor={reel.scheduledFor ?? null}
        videoUrl={videoUrl}
        coverUrl={coverUrl}
        warnings={reel.assets?.warnings ?? []}
        meta={reel.assets ? { durationSec: reel.assets.durationSec ?? null, width: reel.assets.width ?? null, height: reel.assets.height ?? null } : null}
        publish={reel.publish ? { mediaId: reel.publish.mediaId ?? null, permalink: reel.publish.permalink ?? null, publishedAt: reel.publish.publishedAt ?? null, lastError: reel.publish.lastError ?? null, attempts: reel.publish.attempts } : null}
      />
    </>
  );
}
