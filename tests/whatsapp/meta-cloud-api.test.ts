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

  describe("template components", () => {
    async function sentTemplate(message: Record<string, unknown>): Promise<Record<string, unknown>> {
      let sent: Record<string, unknown> = {};
      const transport = vi.fn(async (_url: string, init: RequestInit) => {
        sent = JSON.parse(String(init.body)).template;
        return new Response(JSON.stringify({ messages: [{ id: "wamid.t" }] }), { status: 200 });
      });
      await new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0", transport }).send({
        senderPhoneId: "phone-1",
        recipientPhoneE164: "+628120000001",
        message: { kind: "template", templateId: "t", language: "id", ...message } as never,
      });
      return sent;
    }

    it("orders positional body parameters numerically", async () => {
      await expect(sentTemplate({ variables: { "2": "B", "10": "J", "1": "A" } })).resolves.toMatchObject({
        components: [{ type: "body", parameters: [{ type: "text", text: "A" }, { type: "text", text: "B" }, { type: "text", text: "J" }] }],
      });
    });

    it("keeps legacy named catalog keys positional in insertion order", async () => {
      await expect(sentTemplate({ variables: { firstName: "Ari", code: "X1" } })).resolves.toEqual({
        name: "t",
        language: { code: "id" },
        components: [{ type: "body", parameters: [{ type: "text", text: "Ari" }, { type: "text", text: "X1" }] }],
      });
    });

    it("sends named header and body parameters and URL button parameters", async () => {
      await expect(sentTemplate({ parameterFormat: "NAMED", variables: { first_name: "Ari", "header.store": "Toko", "button.1": "abc" } })).resolves.toEqual({
        name: "t",
        language: { code: "id" },
        components: [
          { type: "header", parameters: [{ type: "text", parameter_name: "store", text: "Toko" }] },
          { type: "body", parameters: [{ type: "text", parameter_name: "first_name", text: "Ari" }] },
          { type: "button", sub_type: "url", index: "1", parameters: [{ type: "text", text: "abc" }] },
        ],
      });
    });

    it("sends a media header as a link", async () => {
      await expect(sentTemplate({ variables: { "header.image": "https://cdn.example.test/promo.jpg", "1": "Ari" } })).resolves.toMatchObject({
        components: [
          { type: "header", parameters: [{ type: "image", image: { link: "https://cdn.example.test/promo.jpg" } }] },
          { type: "body", parameters: [{ type: "text", text: "Ari" }] },
        ],
      });
    });

    it("omits components for a template without variables", async () => {
      await expect(sentTemplate({ variables: {} })).resolves.toEqual({ name: "t", language: { code: "id" } });
    });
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
