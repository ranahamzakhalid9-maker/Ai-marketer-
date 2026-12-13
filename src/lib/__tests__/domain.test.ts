import { describe, expect, it } from "vitest";
import { authorisedContact, completeness, mergeProfile, profileGaps, AutomationSettingsSchema, DEFAULT_AUTOMATION } from "../domain";

describe("domain", () => {
  it("reports every gap on an empty profile", () => {
    const c = completeness({});
    expect(c.ready).toBe(false);
    expect(c.pct).toBe(0);
    expect(c.gaps).toHaveLength(12);
  });

  it("never exposes contact details that were not authorised", () => {
    const p = { contact: { phone: "0300", email: "a@b.com", allowedInReels: ["phone" as const], allowedInCaptions: [] } };
    expect(authorisedContact(p, "reel")).toEqual({ phone: "0300" });
    expect(authorisedContact(p, "caption")).toEqual({});
    expect(authorisedContact({}, "reel")).toEqual({});
  });

  it("merges profiles: lists union, products by name, scalars overwrite, blanks ignored", () => {
    const base = { businessName: "A", sellingPoints: ["x"], products: [{ name: "Ghee", description: "old" }] };
    const merged = mergeProfile(base, { businessName: "", sellingPoints: ["y"], products: [{ name: "ghee", description: "new" }, { name: "Flour" }] });
    expect(merged.businessName).toBe("A");
    expect(merged.sellingPoints).toEqual(expect.arrayContaining(["x", "y"]));
    expect(merged.products).toHaveLength(2);
    expect(merged.products?.find((p) => p.name.toLowerCase() === "ghee")?.description).toBe("new");
  });

  it("requires an explicit answer about public contact details", () => {
    expect(profileGaps({})).toContain("which contact details may appear publicly");
    expect(profileGaps({ contact: { consentAnswered: true } })).not.toContain("which contact details may appear publicly");
  });

  it("default automation is conservative and valid", () => {
    expect(AutomationSettingsSchema.safeParse(DEFAULT_AUTOMATION).success).toBe(true);
    expect(DEFAULT_AUTOMATION.autoPublish).toBe(false);
    expect(DEFAULT_AUTOMATION.autoGenerate).toBe(false);
    expect(DEFAULT_AUTOMATION.approvalRequired).toBe(true);
  });

  it("rejects bad posting times", () => {
    expect(AutomationSettingsSchema.safeParse({ ...DEFAULT_AUTOMATION, preferredTimes: ["25:00"] }).success).toBe(false);
  });
});
