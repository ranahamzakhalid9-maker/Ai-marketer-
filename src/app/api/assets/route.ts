import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, getUserOrNull } from "@/lib/auth/session";
import { ASSET_KINDS, assetsCol, createUploadUrl, validateUpload, type AssetDoc } from "@/lib/assets";
import { adminStorage } from "@/lib/firebase/admin";
import { audit } from "@/lib/audit";
import { apiError } from "@/lib/http";

const start = z.object({ step: z.literal("start"), kind: z.enum(ASSET_KINDS), name: z.string().min(1), contentType: z.string().min(3), size: z.number().int().positive() });
const finish = z.object({
  step: z.literal("finish"),
  kind: z.enum(ASSET_KINDS),
  name: z.string(),
  path: z.string(),
  contentType: z.string(),
  size: z.number().int().positive(),
  licenseConfirmed: z.boolean().optional(),
});
const del = z.object({ id: z.string().min(1) });

/** Step 1 "start": returns a signed upload URL. Step 2 "finish": verifies the object exists and records it. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const wid = user.workspaceId;
    const json = await req.json();

    if (json.step === "start") {
      const b = start.parse(json);
      validateUpload(b.kind, b.contentType, b.size);
      return NextResponse.json(await createUploadUrl(wid, b.kind, b.name, b.contentType));
    }
    const b = finish.parse(json);
    if (!b.path.startsWith(`workspaces/${wid}/brand/`)) return NextResponse.json({ error: "Invalid path" }, { status: 400 });
    if (b.kind === "music" && !b.licenseConfirmed) return NextResponse.json({ error: "Confirm that you own or have licensed this music before adding it." }, { status: 400 });
    const [exists] = await adminStorage().bucket().file(b.path).exists();
    if (!exists) return NextResponse.json({ error: "Upload did not complete. Please try again." }, { status: 400 });
    const doc: AssetDoc = { kind: b.kind, name: b.name, path: b.path, contentType: b.contentType, size: b.size, licenseConfirmed: b.licenseConfirmed, createdAt: Date.now() };
    const ref = await assetsCol(wid).add(doc);
    await audit(wid, "asset.added", "user", { kind: b.kind });
    return NextResponse.json({ id: ref.id });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("A ")) return NextResponse.json({ error: err.message }, { status: 400 });
    if (err instanceof Error && err.message.startsWith("File must")) return NextResponse.json({ error: err.message }, { status: 400 });
    return apiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await getUserOrNull();
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const { id } = del.parse(await req.json());
    const ref = assetsCol(user.workspaceId).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ ok: true });
    await adminStorage().bucket().file((snap.data() as AssetDoc).path).delete({ ignoreNotFound: true });
    await ref.delete();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiError(err);
  }
}
