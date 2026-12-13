import "server-only";
import { writeFile } from "node:fs/promises";
import { getObjectToFile, putFile, putObject, signedReadUrl } from "@/lib/object-store";

export const generatedPath = (wid: string, reelId: string, name: string) => `workspaces/${wid}/generated/${reelId}/${name}`;

export const uploadFile = (localPath: string, destPath: string, contentType: string) => putFile(localPath, destPath, contentType);
export const uploadBuffer = (buf: Buffer, destPath: string, contentType: string) => putObject(destPath, buf, contentType);
export const downloadStorage = (path: string, localPath: string) => getObjectToFile(path, localPath);

export async function downloadUrl(url: string, localPath: string, maxBytes = 300 * 1024 * 1024) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status}) for ${new URL(url).host}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error("Downloaded file is too large");
  await writeFile(localPath, Buffer.from(await res.arrayBuffer()));
}

/** Time-limited public URL. Instagram's servers fetch the video from this URL while publishing. */
export const signedRead = (path: string, hours = 24) => signedReadUrl(path, hours * 3600);
