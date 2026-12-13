import "server-only";
import { randomUUID } from "node:crypto";
import { adminDb, adminStorage } from "@/lib/firebase/admin";

export const ASSET_KINDS = ["logo", "product_photo", "promo_video", "guidelines", "music"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export interface AssetDoc {
  kind: AssetKind;
  name: string;
  path: string;
  contentType: string;
  size: number;
  /** Music only: the owner confirmed they hold the rights to use this track commercially. */
  licenseConfirmed?: boolean;
  createdAt: number;
}

const ALLOWED: Record<AssetKind, RegExp> = {
  logo: /^image\//,
  product_photo: /^image\//,
  promo_video: /^video\//,
  guidelines: /^(application\/pdf|image\/)/,
  music: /^audio\//,
};
export const MAX_BYTES = 100 * 1024 * 1024;

export const assetsCol = (wid: string) => adminDb().collection(`workspaces/${wid}/assets`);

export function validateUpload(kind: AssetKind, contentType: string, size: number) {
  if (!ALLOWED[kind].test(contentType)) throw new Error(`A ${kind.replace("_", " ")} must be ${kind === "promo_video" ? "a video" : kind === "music" ? "an audio file" : kind === "guidelines" ? "a PDF or image" : "an image"}.`);
  if (size <= 0 || size > MAX_BYTES) throw new Error("File must be under 100 MB.");
}

export async function createUploadUrl(wid: string, kind: AssetKind, fileName: string, contentType: string) {
  const safe = fileName.replace(/[^\w.\-]+/g, "_").slice(-80);
  const path = `workspaces/${wid}/brand/${kind}/${randomUUID()}-${safe}`;
  const [url] = await adminStorage().bucket().file(path).getSignedUrl({ version: "v4", action: "write", expires: Date.now() + 15 * 60 * 1000, contentType });
  return { path, url };
}

export async function signedReadUrl(path: string, hours = 24 * 6) {
  const [url] = await adminStorage().bucket().file(path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + hours * 3600 * 1000 });
  return url;
}
