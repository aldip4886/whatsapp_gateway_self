import { describe, expect, it, vi } from "vitest";
import { MetaCloudApi, MetaCloudApiError } from "../../src/adapters/whatsapp/meta-cloud-api.js";
import { classifyProviderError } from "../../src/modules/messaging/application/error-classification.js";

describe("MetaCloudApi", () => {
  it("maps a normalized text message and returns the provider ID", async () => {
    const transport = vi.fn(async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toMatchObject({ messaging_product: "whatsapp", type: "text", to: "+628120000001" });
      return new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 });
    });

    await expect(new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0", transport }).send({
      senderPhoneId: "phone-1",
      recipientPhoneE164: "+628120000001",
      message: { kind: "text", body: "Hello" },
    })).resolves.toEqual({ providerMessageId: "wamid.1" });
  });

  it("maps approved template language and supported image media", async () => {
    const transport = vi.fn(async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toMatchObject({
        type: "template",
        template: { name: "welcome_v2", language: { code: "id" } },
      });
      return new Response(JSON.stringify({ messages: [{ id: "wamid.template" }] }), { status: 200 });
    });

    await expect(new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0", transport }).send({
      senderPhoneId: "phone-1",
      recipientPhoneE164: "+628120000001",
      message: { kind: "template", templateId: "welcome_v2", language: "id", variables: { firstName: "Ari" } },
    })).resolves.toEqual({ providerMessageId: "wamid.template" });
  });

  it("maps normalized document media without leaking provider fields", async () => {
    const transport = vi.fn(async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toMatchObject({
        type: "document",
        document: { link: "https://cdn.example.test/terms.pdf", caption: "Terms", filename: "terms.pdf" },
      });
      return new Response(JSON.stringify({ messages: [{ id: "wamid.document" }] }), { status: 200 });
    });

    await expect(new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0", transport }).send({
      senderPhoneId: "phone-1",
      recipientPhoneE164: "+628120000001",
      message: { kind: "media", mediaType: "document", url: "https://cdn.example.test/terms.pdf", caption: "Terms", fileName: "terms.pdf" },
    })).resolves.toEqual({ providerMessageId: "wamid.document" });
  });

  it("normalizes provider status payloads", () => {
    const provider = new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0" });
    expect(provider.normalizeStatus({ entry: [{ changes: [{ value: { statuses: [{ id: "wamid.1", status: "delivered", timestamp: "1700000000" }] } }] }] })).toMatchObject([
      { providerMessageId: "wamid.1", status: "DELIVERED" },
    ]);
  });

  it("safely ignores malformed and unknown status payloads", () => {
    const provider = new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0" });
    expect(provider.normalizeStatus(null)).toEqual([]);
    expect(provider.normalizeStatus({ entry: [{ changes: [{ value: { statuses: [null, {}, { id: "wamid.2", status: "queued" }] } }] }] })).toEqual([]);
  });

  it("normalizes replies linked to an outbound provider message", () => {
    const provider = new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0" });
    expect(provider.normalizeReplies({ entry: [{ changes: [{ value: { messages: [{ id: "wamid.reply", timestamp: "1700000000", context: { id: "wamid.outbound" } }] } }] }] })).toMatchObject([
      { providerReplyId: "wamid.reply", providerMessageId: "wamid.outbound", occurredAt: new Date(1_700_000_000_000) },
    ]);
    expect(provider.normalizeReplies({ entry: [{ changes: [{ value: { messages: [{ id: "wamid.unlinked", timestamp: "1700000000" }] } }] }] })).toEqual([]);
  });

  it("classifies rate limits and server failures for safe retry", () => {
    expect(classifyProviderError(new MetaCloudApiError(429, "rate limited"))).toBe("PROVIDER_LIMIT");
    expect(classifyProviderError(new MetaCloudApiError(503, "unavailable"))).toBe("TRANSIENT");
    expect(classifyProviderError(new MetaCloudApiError(400, "invalid request"))).toBe("PERMANENT");
  });
});
