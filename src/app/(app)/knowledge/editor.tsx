"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Card, buttonClass } from "@/components/ui";
import { CONTACT_FIELDS, CONTENT_TYPES, OBJECTIVES, type BusinessProfile, type ContactField, type Product } from "@/lib/domain";

const lines = (v?: string[]) => (v ?? []).join("\n");
const toList = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
const human = (s: string) => s.replace(/_/g, " ");

function Field({ label, value, onChange, multiline, hint }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; hint?: string }) {
  const cls = "mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm outline-none transition focus:border-accent";
  return (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      {multiline ? <textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} className={cls} /> : <input value={value} onChange={(e) => onChange(e.target.value)} className={cls} />}
      {hint && <span className="text-xs text-muted/70">{hint}</span>}
    </label>
  );
}

function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
      {label}
    </label>
  );
}

export function Editor({ initial, initialGaps }: { initial: BusinessProfile; initialGaps: string[] }) {
  const router = useRouter();
  const [p, setP] = useState<BusinessProfile>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [gaps, setGaps] = useState(initialGaps);

  const set = <K extends keyof BusinessProfile>(k: K, v: BusinessProfile[K]) => setP((x) => ({ ...x, [k]: v }));
  const aud = p.audience ?? {};
  const brand = p.brand ?? {};
  const contact = p.contact ?? {};
  const products = p.products ?? [];
  const setProduct = (i: number, patch: Partial<Product>) => set("products", products.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const toggleIn = <T extends string>(arr: T[] | undefined, v: T, on: boolean) => (on ? [...new Set([...(arr ?? []), v])] : (arr ?? []).filter((x) => x !== v));

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/knowledge", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
      const j = (await res.json()) as { error?: string; gaps?: string[] };
      if (!res.ok) throw new Error(j.error ?? "Save failed");
      setGaps(j.gaps ?? []);
      setMsg({ ok: true, text: "Saved." });
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Save failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {gaps.length > 0 && (
        <p className="rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-warn">The AI still needs: {gaps.join(", ")}. Content generation stays locked until these are filled.</p>
      )}

      <Card className="space-y-4">
        <h2 className="text-sm font-medium">Business</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name" value={p.businessName ?? ""} onChange={(v) => set("businessName", v)} />
          <Field label="Category" value={p.category ?? ""} onChange={(v) => set("category", v)} />
          <Field label="Location" value={p.location ?? ""} onChange={(v) => set("location", v)} />
          <Field label="Delivery coverage" value={p.deliveryCoverage ?? ""} onChange={(v) => set("deliveryCoverage", v)} />
          <Field label="Website" value={p.website ?? ""} onChange={(v) => set("website", v)} />
          <Field label="Online store" value={p.onlineStore ?? ""} onChange={(v) => set("onlineStore", v)} />
        </div>
        <Field label="What the business does" multiline value={p.description ?? ""} onChange={(v) => set("description", v)} />
        <Field label="Unique selling proposition" multiline value={p.usp ?? ""} onChange={(v) => set("usp", v)} />
        <Field label="Main selling points (one per line)" multiline value={lines(p.sellingPoints)} onChange={(v) => set("sellingPoints", toList(v))} />
        <Field label="Brand positioning" value={p.positioning ?? ""} onChange={(v) => set("positioning", v)} />
        <Field label="History" multiline value={p.history ?? ""} onChange={(v) => set("history", v)} />
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">Products and services</h2>
          <button type="button" className={buttonClass("ghost")} onClick={() => set("products", [...products, { name: "" }])}>
            <Plus className="size-4" aria-hidden /> Add
          </button>
        </div>
        {products.length === 0 && <p className="text-sm text-muted">No products yet. The AI will not promote anything that is not listed here.</p>}
        {products.map((x, i) => (
          <div key={i} className="space-y-3 rounded-xl border border-line p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" value={x.name} onChange={(v) => setProduct(i, { name: v })} />
              <Field label="Price (exactly as customers see it)" value={x.price ?? ""} onChange={(v) => setProduct(i, { price: v })} hint="Leave empty if you do not want prices mentioned." />
            </div>
            <Field label="Description" multiline value={x.description ?? ""} onChange={(v) => setProduct(i, { description: v })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Variations (one per line)" multiline value={lines(x.variations)} onChange={(v) => setProduct(i, { variations: toList(v) })} />
              <Field label="Selling points (one per line)" multiline value={lines(x.sellingPoints)} onChange={(v) => setProduct(i, { sellingPoints: toList(v) })} />
            </div>
            <button type="button" className="inline-flex items-center gap-1.5 text-xs text-bad hover:underline" onClick={() => set("products", products.filter((_, j) => j !== i))}>
              <Trash2 className="size-3.5" aria-hidden /> Remove product
            </button>
          </div>
        ))}
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-medium">Target audience</h2>
        <Field label="Target customers" multiline value={aud.targetCustomers ?? ""} onChange={(v) => set("audience", { ...aud, targetCustomers: v })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Demographics (optional)" value={aud.demographics ?? ""} onChange={(v) => set("audience", { ...aud, demographics: v })} />
          <Field label="Geographic target" value={aud.geoTarget ?? ""} onChange={(v) => set("audience", { ...aud, geoTarget: v })} />
          <Field label="Interests (one per line)" multiline value={lines(aud.interests)} onChange={(v) => set("audience", { ...aud, interests: toList(v) })} />
          <Field label="Customer problems (one per line)" multiline value={lines(aud.problems)} onChange={(v) => set("audience", { ...aud, problems: toList(v) })} />
          <Field label="Buying motivations (one per line)" multiline value={lines(aud.motivations)} onChange={(v) => set("audience", { ...aud, motivations: toList(v) })} />
          <Field label="Objections (one per line)" multiline value={lines(aud.objections)} onChange={(v) => set("audience", { ...aud, objections: toList(v) })} />
          <Field label="Content languages (one per line)" multiline value={lines(aud.languages)} onChange={(v) => set("audience", { ...aud, languages: toList(v) })} />
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-medium">Brand identity</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Personality" value={brand.personality ?? ""} onChange={(v) => set("brand", { ...brand, personality: v })} />
          <Field label="Voice" value={brand.voice ?? ""} onChange={(v) => set("brand", { ...brand, voice: v })} />
          <Field label="Preferred content style" value={brand.contentStyle ?? ""} onChange={(v) => set("brand", { ...brand, contentStyle: v })} />
          <Field label="Brand colours (hex, one per line)" multiline value={lines(brand.colors)} onChange={(v) => set("brand", { ...brand, colors: toList(v) })} />
          <Field label="Fonts (one per line)" multiline value={lines(brand.fonts)} onChange={(v) => set("brand", { ...brand, fonts: toList(v) })} />
          <Field label="Never say or show (one per line)" multiline value={lines(brand.avoid)} onChange={(v) => set("brand", { ...brand, avoid: toList(v) })} hint="Claims, tones or topics the AI must avoid." />
        </div>
        <Field label="Brand guidelines" multiline value={brand.guidelines ?? ""} onChange={(v) => set("brand", { ...brand, guidelines: v })} />
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-medium">Marketing objectives and content</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {OBJECTIVES.map((o) => (
            <Toggle key={o} label={human(o)} on={!!p.objectives?.includes(o)} set={(on) => set("objectives", toggleIn(p.objectives, o, on))} />
          ))}
        </div>
        <hr className="border-line" />
        <div className="grid gap-2 sm:grid-cols-2">
          {CONTENT_TYPES.map((o) => (
            <Toggle key={o} label={human(o)} on={!!p.contentPreferences?.includes(o)} set={(on) => set("contentPreferences", toggleIn(p.contentPreferences, o, on))} />
          ))}
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="text-sm font-medium">Public contact details</h2>
        <p className="text-sm text-muted">Nothing here is ever shown unless you tick the surface. Unticked details stay private.</p>
        <div className="space-y-3">
          {CONTACT_FIELDS.map((f: ContactField) => (
            <div key={f} className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
              <Field label={human(f)} value={contact[f] ?? ""} onChange={(v) => set("contact", { ...contact, [f]: v })} />
              <Toggle label="In Reels" on={!!contact.allowedInReels?.includes(f)} set={(on) => set("contact", { ...contact, allowedInReels: toggleIn(contact.allowedInReels, f, on) })} />
              <Toggle label="In captions" on={!!contact.allowedInCaptions?.includes(f)} set={(on) => set("contact", { ...contact, allowedInCaptions: toggleIn(contact.allowedInCaptions, f, on) })} />
            </div>
          ))}
        </div>
        <Field label="Ordering instructions" multiline value={contact.orderingInstructions ?? ""} onChange={(v) => set("contact", { ...contact, orderingInstructions: v })} />
        <Field label="Call-to-action preferences" value={contact.ctaPreferences ?? ""} onChange={(v) => set("contact", { ...contact, ctaPreferences: v })} />
        <Toggle label="I have reviewed the contact choices above" on={!!contact.consentAnswered} set={(on) => set("contact", { ...contact, consentAnswered: on })} />
      </Card>

      <div className="sticky bottom-4 flex items-center gap-4 rounded-2xl border border-line bg-surface/95 p-4 backdrop-blur">
        <button onClick={save} disabled={busy} className={buttonClass()}>
          {busy ? "Saving…" : "Save knowledge base"}
        </button>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-good" : "text-sm text-bad"}>
            {msg.text}
          </p>
        )}
      </div>
    </div>
  );
}
