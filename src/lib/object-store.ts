import "server-only";
import { readFile, writeFile } from "node:fs/promises";
import { EnvError } from "@/lib/env";

/**
 * File storage on Supabase Storage (free plan, no card needed), used instead of Firebase Storage
 * (which now requires a paid Blaze plan). The bucket is PRIVATE; every read/upload goes through
 * short-lived signed URLs created here with the service-role key, which never leaves the server.
 * Free plan limit: 50 MB per file.
 */

const need = () => {
  const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter((k) => !process.env[k]?.trim());
  if (missing.length) throw new EnvError(missing, "supabase");
};
const base = () => process.env.SUPABASE_URL!.trim().replace(/\/+$/, "");
const bucket = () => (process.env.SUPABASE_BUCKET?.trim() || "reels");
const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

async function call(path: string, init: RequestInit & { raw?: boolean } = {}) {
  need();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!.trim();
  const res = await fetch(`${base()}/storage/v1${path}`, {
    ...init,
    headers: { authorization: `Bearer ${key}`, apikey: key, ...(init.headers ?? {}) },
  });
  return res;
}

async function fail(res: Response, what: string): Promise<never> {
  const body = await res.text().catch(() => "");
  throw new Error(`Supabase Storage ${what} failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
}

export async function putObject(path: string, data: Buffer, contentType: string) {
  const res = await call(`/object/${bucket()}/${enc(path)}`, { method: "POST", headers: { "content-type": contentType, "x-upsert": "true" }, body: new Uint8Array(data) });
  if (!res.ok) await fail(res, "upload");
}

export async function putFile(localPath: string, path: string, contentType: string) {
  await putObject(path, await readFile(localPath), contentType);
}

export async function getObjectToFile(path: string, localPath: string) {
  const res = await call(`/object/authenticated/${bucket()}/${enc(path)}`);
  if (!res.ok) await fail(res, "download");
  await writeFile(localPath, Buffer.from(await res.arrayBuffer()));
}

export async function objectExists(path: string): Promise<boolean> {
  const res = await call(`/object/info/authenticated/${bucket()}/${enc(path)}`);
  if (res.status === 404 || res.status === 400) return false;
  if (!res.ok) await fail(res, "lookup");
  return true;
}

export async function removeObjects(paths: string[]) {
  if (!paths.length) return;
  const res = await call(`/object/${bucket()}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefixes: paths }) });
  if (!res.ok) await fail(res, "delete");
}

export async function listObjects(prefix: string): Promise<string[]> {
  const folder = prefix.replace(/\/+$/, "");
  const res = await call(`/object/list/${bucket()}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefix: folder, limit: 1000 }) });
  if (!res.ok) await fail(res, "list");
  const rows = (await res.json()) as { name: string }[];
  return rows.map((r) => `${folder}/${r.name}`);
}

/** Time-limited URL that anyone holding it can read (Instagram's servers fetch the video from it). */
export async function signedReadUrl(path: string, seconds: number) {
  const res = await call(`/object/sign/${bucket()}/${enc(path)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expiresIn: seconds }) });
  if (!res.ok) await fail(res, "sign");
  const j = (await res.json()) as { signedURL: string };
  return `${base()}/storage/v1${j.signedURL}`;
}

/** One-time URL the browser can PUT a file to directly (valid ~2 hours). */
export async function signedUploadUrl(path: string) {
  const res = await call(`/object/upload/sign/${bucket()}/${enc(path)}`, { method: "POST", headers: { "x-upsert": "true" } });
  if (!res.ok) await fail(res, "sign upload");
  const j = (await res.json()) as { url: string };
  return `${base()}/storage/v1${j.url}`;
}
