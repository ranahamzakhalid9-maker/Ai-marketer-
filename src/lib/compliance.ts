import { authorisedContact, type BusinessProfile, type Script } from "@/lib/domain";

/**
 * Deterministic safety checks that run in addition to the AI quality review.
 * Rules here are hard blockers: a Reel with any blocker is never auto-published.
 */

const digits = (s: string) => s.replace(/\D/g, "");
const norm = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");

const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const URL_RE = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|pk|io|co|store|shop|app|in|uk|us|ae)\b(?:\/\S*)?/gi;
const HANDLE_RE = /(^|\s)@[A-Za-z0-9._]{2,30}/g;

export function textOf(script: Script): string {
  return [script.hook, script.voiceover, script.callToAction, script.caption, script.coverText, ...script.scenes.flatMap((s) => [s.voiceoverLine, s.onScreenText])].join("\n");
}

/** Contact details present in `text` that the owner has not explicitly authorised for that surface. */
export function findUnauthorisedContact(text: string, profile: BusinessProfile, surface: "reel" | "caption"): string[] {
  const allowed = authorisedContact(profile, surface);
  const allowedDigits = new Set(Object.values(allowed).map(digits).filter((d) => d.length >= 7));
  const allowedStrings = new Set(Object.values(allowed).map(norm));
  const bad: string[] = [];

  for (const m of text.match(PHONE_RE) ?? []) {
    const d = digits(m);
    if (d.length >= 8 && ![...allowedDigits].some((a) => a.endsWith(d) || d.endsWith(a))) bad.push(m.trim());
  }
  for (const m of text.match(EMAIL_RE) ?? []) if (!allowedStrings.has(norm(m))) bad.push(m);
  for (const m of text.match(URL_RE) ?? []) if (![...allowedStrings].some((a) => a.includes(norm(m)) || norm(m).includes(a))) bad.push(m);
  for (const m of text.match(HANDLE_RE) ?? []) {
    const h = m.trim().replace(/^@/, "").toLowerCase();
    if (![...allowedStrings].some((a) => a.replace(/^@/, "") === h || a.includes(h))) bad.push(m.trim());
  }
  return [...new Set(bad)];
}

const MONEY_RE = /(?:rs\.?|pkr|usd|\$|€|£)\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:rs|pkr|usd|rupees?|dollars?)\b/gi;
const DISCOUNT_RE = /\b\d{1,3}\s?%\s?(?:off|discount)|\b(?:discount|sale|free delivery|buy one get one|bogo|limited time|offer)\b/gi;

/** Prices and offers may only appear if they exist verbatim in the knowledge base. */
export function findUnverifiedPricing(text: string, profile: BusinessProfile): string[] {
  const kb = JSON.stringify(profile).toLowerCase();
  const kbDigits = digits(kb);
  const bad: string[] = [];
  for (const m of text.match(MONEY_RE) ?? []) {
    const d = digits(m);
    if (d && !kbDigits.includes(d)) bad.push(m.trim());
  }
  for (const m of text.match(DISCOUNT_RE) ?? []) {
    if (!kb.includes(m.toLowerCase().trim())) bad.push(m.trim());
  }
  return [...new Set(bad)];
}

export interface Issue {
  severity: "blocker" | "warning";
  problem: string;
  fix?: string;
}

/** Instagram caption limits: 2200 chars, 30 hashtags. We stay stricter on hashtags for quality. */
export function deterministicChecks(script: Script, profile: BusinessProfile): Issue[] {
  const issues: Issue[] = [];
  const reelText = [script.hook, script.voiceover, script.callToAction, script.coverText, ...script.scenes.flatMap((s) => [s.voiceoverLine, s.onScreenText])].join("\n");

  const badReel = findUnauthorisedContact(reelText, profile, "reel");
  if (badReel.length) issues.push({ severity: "blocker", problem: `Video text contains contact details the owner has not authorised for Reels: ${badReel.join(", ")}`, fix: "Remove them or authorise them in Brand Knowledge." });
  const badCap = findUnauthorisedContact(script.caption, profile, "caption");
  if (badCap.length) issues.push({ severity: "blocker", problem: `Caption contains contact details the owner has not authorised for captions: ${badCap.join(", ")}` });

  const pricing = findUnverifiedPricing([reelText, script.caption].join("\n"), profile);
  if (pricing.length) issues.push({ severity: "blocker", problem: `Prices or offers not found in the knowledge base: ${pricing.join(", ")}`, fix: "Only state prices and offers the owner has provided." });

  const avoid = (profile.brand?.avoid ?? []).filter(Boolean);
  const lower = [reelText, script.caption].join("\n").toLowerCase();
  for (const a of avoid) if (lower.includes(a.toLowerCase())) issues.push({ severity: "blocker", problem: `Uses a term the owner said to avoid: "${a}"` });

  if (script.caption.length > 2200) issues.push({ severity: "blocker", problem: `Caption is ${script.caption.length} characters; Instagram's limit is 2,200.` });
  const tags = script.hashtags;
  if (tags.some((t) => !/^#?[\p{L}\p{N}_]+$/u.test(t))) issues.push({ severity: "blocker", problem: "A hashtag contains spaces or invalid characters." });
  if (tags.length > 30) issues.push({ severity: "blocker", problem: "More than 30 hashtags." });

  const total = script.scenes.reduce((s, x) => s + x.durationSec, 0);
  if (total < 8) issues.push({ severity: "warning", problem: `Planned length is only ${total}s; very short Reels rarely tell a complete story.` });
  if (total > 75) issues.push({ severity: "warning", problem: `Planned length is ${total}s; consider keeping Reels under 60s.` });
  return issues;
}

/** Final caption exactly as it will be published (hashtags appended once). */
export function finalCaption(script: Script): string {
  const tags = script.hashtags.map((t) => (t.startsWith("#") ? t : `#${t}`));
  const base = script.caption.replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trimEnd();
  return `${base}\n\n${tags.join(" ")}`.slice(0, 2200);
}
