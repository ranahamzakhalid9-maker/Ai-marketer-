import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { objectExists, putObject, signedReadUrl, signedUploadUrl } from "../object-store";

const calls: { url: string; init: RequestInit }[] = [];
beforeEach(() => {
  process.env.SUPABASE_URL = "https://abc.supabase.co/";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-key";
  calls.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

function mock(status: number, body: unknown = {}) {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  });
}

describe("object store (Supabase)", () => {
  it("uploads with upsert and the service key, encoding path segments", async () => {
    mock(200);
    await putObject("workspaces/w1/a b.mp4", Buffer.from("x"), "video/mp4");
    expect(calls[0]!.url).toBe("https://abc.supabase.co/storage/v1/object/reels/workspaces/w1/a%20b.mp4");
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(h["x-upsert"]).toBe("true");
    expect(h.authorization).toBe("Bearer service-key");
  });

  it("builds absolute signed read and upload URLs", async () => {
    mock(200, { signedURL: "/object/sign/reels/p.mp4?token=t" });
    expect(await signedReadUrl("p.mp4", 60)).toBe("https://abc.supabase.co/storage/v1/object/sign/reels/p.mp4?token=t");
    mock(200, { url: "/object/upload/sign/reels/p.mp4?token=u" });
    expect(await signedUploadUrl("p.mp4")).toBe("https://abc.supabase.co/storage/v1/object/upload/sign/reels/p.mp4?token=u");
  });

  it("reports missing objects and surfaces real errors", async () => {
    mock(404, { error: "not_found" });
    expect(await objectExists("nope")).toBe(false);
    mock(500, { error: "boom" });
    await expect(objectExists("x")).rejects.toThrow(/HTTP 500/);
  });

  it("names the missing variables when unconfigured", async () => {
    delete process.env.SUPABASE_URL;
    await expect(putObject("a", Buffer.from("x"), "text/plain")).rejects.toThrow(/SUPABASE_URL/);
  });
});
