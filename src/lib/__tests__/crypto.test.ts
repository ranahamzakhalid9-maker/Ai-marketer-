import { describe, expect, it } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret } from "../crypto";
import { parseSignedRequest } from "../instagram/signed-request";

const key = randomBytes(32).toString("base64");

describe("token encryption", () => {
  it("round-trips", () => {
    const enc = encryptSecret("IGAA-secret-token", "ws1", key);
    expect(enc).not.toContain("IGAA");
    expect(decryptSecret(enc, "ws1", key)).toBe("IGAA-secret-token");
  });
  it("is bound to the tenant (wrong workspace fails)", () => {
    const enc = encryptSecret("tok", "ws1", key);
    expect(() => decryptSecret(enc, "ws2", key)).toThrow();
  });
  it("detects tampering", () => {
    const enc = encryptSecret("tok", "ws1", key).split(".");
    enc[3] = Buffer.from("x".repeat(3)).toString("base64url");
    expect(() => decryptSecret(enc.join("."), "ws1", key)).toThrow();
  });
  it("rejects a bad key length", () => {
    expect(() => encryptSecret("t", "w", Buffer.from("short").toString("base64"))).toThrow(/32 bytes/);
  });
});

describe("signed_request", () => {
  const secret = "app-secret";
  const make = (payload: object, s = secret) => {
    const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return `${createHmac("sha256", s).update(p).digest("base64url")}.${p}`;
  };
  it("accepts a valid signature", () => {
    expect(parseSignedRequest(make({ user_id: "42" }), secret).user_id).toBe("42");
  });
  it("rejects a forged signature", () => {
    expect(() => parseSignedRequest(make({ user_id: "42" }, "other"), secret)).toThrow();
  });
});
