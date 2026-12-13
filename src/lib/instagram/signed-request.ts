import { createHmac, timingSafeEqual } from "node:crypto";

/** Verifies a Meta `signed_request` (deauthorize / data-deletion callbacks) and returns its payload. */
export function parseSignedRequest(signedRequest: string, appSecret: string): { user_id?: string | number; [k: string]: unknown } {
  const [sig, payload] = signedRequest.split(".");
  if (!sig || !payload) throw new Error("Malformed signed_request");
  const expected = createHmac("sha256", appSecret).update(payload).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error("Invalid signed_request signature");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
}
