import { describe, expect, it } from "vitest";
import { validateWebhookUrl } from "../notify";

describe("webhook URL validation (SSRF)", () => {
  it("rejects http, localhost and private IPs", async () => {
    expect(await validateWebhookUrl("http://example.com/x")).toMatch(/https/);
    expect(await validateWebhookUrl("https://localhost/x")).toBeTruthy();
    expect(await validateWebhookUrl("https://127.0.0.1/x")).toBeTruthy();
    expect(await validateWebhookUrl("https://169.254.169.254/latest")).toBeTruthy();
    expect(await validateWebhookUrl("https://192.168.1.5/x")).toBeTruthy();
    expect(await validateWebhookUrl("not a url")).toBeTruthy();
  });
  it("accepts a public https IP literal", async () => {
    expect(await validateWebhookUrl("https://8.8.8.8/hook")).toBeNull();
  });
});
