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

  it("normalizes provider status payloads", () => {
    const provider = new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0" });
    expect(provider.normalizeStatus({ entry: [{ changes: [{ value: { statuses: [{ id: "wamid.1", status: "delivered", timestamp: "1700000000" }] } }] }] })).toMatchObject([
      { providerMessageId: "wamid.1", status: "DELIVERED" },
    ]);
  });

  it("classifies rate limits and server failures for safe retry", () => {
    expect(classifyProviderError(new MetaCloudApiError(429, "rate limited"))).toBe("PROVIDER_LIMIT");
    expect(classifyProviderError(new MetaCloudApiError(503, "unavailable"))).toBe("TRANSIENT");
    expect(classifyProviderError(new MetaCloudApiError(400, "invalid request"))).toBe("PERMANENT");
  });
});
