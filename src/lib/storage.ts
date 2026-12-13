import "server-only";
import { writeFile } from "node:fs/promises";
import { adminStorage } from "@/lib/firebase/admin";

export const generatedPath = (wid: string, reelId: string, name: string) => `workspaces/${wid}/generated/${reelId}/${name}`;

export async function uploadFile(localPath: string, destPath: string, contentType: string) {
  await adminStorage().bucket().upload(localPath, { destination: destPath, metadata: { contentType, cacheControl: "private, max-age=3600" } });
}

export async function uploadBuffer(buf: Buffer, destPath: string, contentType: string) {
  await adminStorage().bucket().file(destPath).save(buf, { contentType, resumable: false });
}

export async function downloadStorage(path: string, localPath: string) {
  await adminStorage().bucket().file(path).download({ destination: localPath });
}

export async function downloadUrl(url: string, localPath: string, maxBytes = 300 * 1024 * 1024) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}) for ${new URL(url).host}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error("Downloaded file is too large");
  await writeFile(localPath, Buffer.from(await res.arrayBuffer()));
}

/** Time-limited public URL. Instagram's servers fetch the video from this URL while publishing. */
export async function signedRead(path: string, hours = 24) {
  const [url] = await adminStorage().bucket().file(path).getSignedUrl({ version: "v4", action: "read", expires: Date.now() + hours * 3600_000 });
  return url;
}
