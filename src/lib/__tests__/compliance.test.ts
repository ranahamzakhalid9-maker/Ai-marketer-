import { describe, expect, it } from "vitest";
import { deterministicChecks, findUnauthorisedContact, findUnverifiedPricing, finalCaption } from "../compliance";
import type { BusinessProfile, Script } from "../domain";

const profile: BusinessProfile = {
  businessName: "Pure Harvest",
  products: [{ name: "Desi Ghee", price: "Rs 4,500 per kg" }],
  brand: { avoid: ["cure"] },
  contact: { whatsapp: "+92 300 1234567", website: "pureharvest.pk", email: "hi@pureharvest.pk", allowedInReels: ["whatsapp"], allowedInCaptions: ["whatsapp", "website"], consentAnswered: true },
};

const script = (over: Partial<Script> = {}): Script => ({
  hook: "Do you know what is in your ghee?",
  voiceover: "Pure ghee from our farm.",
  scenes: [
    { index: 1, durationSec: 5, voiceoverLine: "a", onScreenText: "b", visualPrompt: "v" },
    { index: 2, durationSec: 5, voiceoverLine: "a", onScreenText: "b", visualPrompt: "v" },
    { index: 3, durationSec: 5, voiceoverLine: "a", onScreenText: "b", visualPrompt: "v" },
  ],
  callToAction: "Order on WhatsApp",
  caption: "Real ghee.",
  hashtags: ["#ghee", "#organic", "#pakistan"],
  coverText: "Real ghee",
  coverPrompt: "p",
  claimsMade: [],
  ...over,
});

describe("contact authorisation", () => {
  it("allows an authorised number in reels", () => {
    expect(findUnauthorisedContact("Call +92 300 1234567", profile, "reel")).toEqual([]);
  });
  it("blocks an unknown number", () => {
    expect(findUnauthorisedContact("Call 0321 7654321 now", profile, "reel")).toHaveLength(1);
  });
  it("blocks a website not authorised for reels, but allows it for captions", () => {
    expect(findUnauthorisedContact("visit pureharvest.pk", profile, "reel")).not.toEqual([]);
    expect(findUnauthorisedContact("visit pureharvest.pk", profile, "caption")).toEqual([]);
  });
  it("blocks an email that was never authorised", () => {
    expect(findUnauthorisedContact("mail hi@pureharvest.pk", profile, "caption")).not.toEqual([]);
  });
});

describe("pricing and offers", () => {
  it("accepts a price present in the knowledge base", () => {
    expect(findUnverifiedPricing("Only Rs 4,500", profile)).toEqual([]);
  });
  it("rejects an invented price", () => {
    expect(findUnverifiedPricing("Only Rs 3,999", profile)).not.toEqual([]);
  });
  it("rejects an invented discount", () => {
    expect(findUnverifiedPricing("Get 20% off today", profile)).not.toEqual([]);
  });
});

describe("deterministicChecks", () => {
  it("passes a clean script", () => {
    expect(deterministicChecks(script(), profile).filter((i) => i.severity === "blocker")).toEqual([]);
  });
  it("blocks avoided terms", () => {
    expect(deterministicChecks(script({ voiceover: "This will cure everything" }), profile).some((i) => i.severity === "blocker")).toBe(true);
  });
  it("blocks over-long captions", () => {
    expect(deterministicChecks(script({ caption: "x".repeat(2300) }), profile).some((i) => i.problem.includes("2,200"))).toBe(true);
  });
});

describe("finalCaption", () => {
  it("appends hashtags once", () => {
    const out = finalCaption(script({ caption: "Real ghee. #ghee" }));
    expect(out.match(/#ghee/g)).toHaveLength(1);
    expect(out).toContain("#organic");
  });
});
