"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Upload } from "lucide-react";
import { Card } from "@/components/ui";

const KINDS = [
  { id: "logo", label: "Logo", accept: "image/*" },
  { id: "product_photo", label: "Product photo", accept: "image/*" },
  { id: "promo_video", label: "Promotional video", accept: "video/*" },
  { id: "guidelines", label: "Brand guidelines", accept: "application/pdf,image/*" },
  { id: "music", label: "Licensed music", accept: "audio/*" },
] as const;

interface A {
  id: string;
  kind: string;
  name: string;
  size: number;
  licenseConfirmed: boolean;
}

export function AssetsPanel({ assets }: { assets: A[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<(typeof KINDS)[number]["id"]>("logo");
  const [license, setLicense] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setErr(null);
    try {
      const contentType = file.type || "application/octet-stream";
      const post = (b: object) => fetch("/api/assets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
      const s = await post({ step: "start", kind, name: file.name, contentType, size: file.size });
      const sj = (await s.json()) as { error?: string; url?: string; path?: string };
      if (!s.ok || !sj.url) throw new Error(sj.error ?? "Could not start upload");
      const put = await fetch(sj.url, { method: "PUT", headers: { "content-type": contentType, "x-upsert": "true" }, body: file });
      if (!put.ok) throw new Error(`Storage rejected the upload (HTTP ${put.status}). Check the bucket CORS settings in the README.`);
      const f = await post({ step: "finish", kind, name: file.name, path: sj.path, contentType, size: file.size, licenseConfirmed: kind === "music" ? license : undefined });
      const fj = (await f.json()) as { error?: string };
      if (!f.ok) throw new Error(fj.error ?? "Could not save asset");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    await fetch("/api/assets", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    router.refresh();
  }

  return (
    <Card className="space-y-4">
      <h2 className="text-sm font-medium">Brand assets</h2>
      <p className="text-sm text-muted">The AI only uses media you upload here or generates new media. Music is used only if you confirm you hold the rights.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="block text-muted">Type</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="mt-1 rounded-xl border border-line bg-bg px-3 py-2 text-sm">
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        {kind === "music" && (
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" checked={license} onChange={(e) => setLicense(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />I own or have licensed this track for commercial use
          </label>
        )}
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-white/[0.03] px-4 py-2.5 text-sm hover:bg-white/[0.07]">
          <Upload className="size-4" aria-hidden /> {busy ? "Uploading…" : "Choose file"}
          <input type="file" hidden disabled={busy} accept={KINDS.find((k) => k.id === kind)?.accept} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
      </div>
      {err && (
        <p role="alert" className="text-sm text-bad">
          {err}
        </p>
      )}
      {assets.length === 0 ? (
        <p className="text-sm text-muted">No assets uploaded.</p>
      ) : (
        <ul className="divide-y divide-line">
          {assets.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0 truncate">
                <span className="mr-2 rounded bg-white/5 px-1.5 py-0.5 text-xs text-muted">{a.kind.replace("_", " ")}</span>
                {a.name}
              </span>
              <span className="flex shrink-0 items-center gap-3 text-xs text-muted">
                {(a.size / 1024 / 1024).toFixed(1)} MB
                <button onClick={() => remove(a.id)} aria-label={`Delete ${a.name}`} className="hover:text-bad">
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
