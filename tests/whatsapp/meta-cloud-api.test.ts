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

  it("normalizes account-level webhook changes with the WABA ID and entry time", () => {
    const provider = new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0", transport: vi.fn() });
    const payload = {
      object: "whatsapp_business_account",
      entry: [{
        id: "waba-provider-1",
        time: 1_765_600_000,
        changes: [
          { field: "account_update", value: { phone_number: "15550001111", event: "ACCOUNT_RESTRICTION", restriction_info: [{ restriction_type: "RESTRICTED_BIZ_INITIATED_MESSAGING" }] } },
          { field: "account_review_update", value: { decision: "REJECTED" } },
          { field: "phone_number_quality_update", value: { display_phone_number: "15550001111", event: "DOWNGRADE", current_limit: "TIER_1K" } },
          { field: "messages", value: { statuses: [] } },
        ],
      }],
    };

    expect(provider.normalizeAccountEvents(payload)).toEqual([
      {
        providerAccountId: "waba-provider-1",
        field: "account_update",
        event: "ACCOUNT_RESTRICTION",
        occurredAt: new Date(1_765_600_000_000),
        details: payload.entry[0]!.changes[0]!.value,
      },
      {
        providerAccountId: "waba-provider-1",
        field: "account_review_update",
        event: "REJECTED",
        occurredAt: new Date(1_765_600_000_000),
        details: { decision: "REJECTED" },
      },
      {
        providerAccountId: "waba-provider-1",
        field: "phone_number_quality_update",
        event: "DOWNGRADE",
        occurredAt: new Date(1_765_600_000_000),
        details: payload.entry[0]!.changes[2]!.value,
      },
    ]);
  });

  it("ignores account changes without a WABA ID or with a malformed value", () => {
    const provider = new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0", transport: vi.fn() });

    expect(provider.normalizeAccountEvents({ entry: [{ time: 1, changes: [{ field: "account_update", value: { event: "X" } }] }] })).toEqual([]);
    expect(provider.normalizeAccountEvents({ entry: [{ id: "w", time: 1, changes: [{ field: "account_update", value: "x" }, null] }] })).toEqual([]);
    expect(provider.normalizeAccountEvents({ entry: [{ id: "w", time: 1, changes: [{ field: "account_update", value: {} }] }] })).toMatchObject([{ event: "UNKNOWN" }]);
    expect(provider.normalizeAccountEvents(null)).toEqual([]);
  });

  it("classifies rate limits and server failures for safe retry", () => {
    expect(classifyProviderError(new MetaCloudApiError(429, "rate limited"))).toBe("PROVIDER_LIMIT");
    expect(classifyProviderError(new MetaCloudApiError(503, "unavailable"))).toBe("TRANSIENT");
    expect(classifyProviderError(new MetaCloudApiError(400, "invalid request"))).toBe("PERMANENT");
  });

  describe("inbound messages and marketing preferences", () => {
    const provider = new MetaCloudApi({ accessToken: "secret", apiVersion: "v23.0", transport: vi.fn() });
    const metadata = { display_phone_number: "15550001111", phone_number_id: "phone-1" };
    const webhook = (value: Record<string, unknown>) => ({ entry: [{ id: "waba-1", changes: [{ value: { messaging_product: "whatsapp", metadata, ...value } }] }] });
    const occurredAt = new Date(1_765_600_000_000);

    it("reads text and button messages with their sender", () => {
      expect(provider.normalizeInboundMessages(webhook({ messages: [
        { from: "6281200000001", id: "wamid.1", timestamp: "1765600000", type: "text", text: { body: "STOP" } },
        { from: "6281200000001", id: "wamid.2", timestamp: "1765600000", type: "button", button: { text: "Berhenti", payload: "x" }, context: { id: "wamid.out" } },
        { from: "6281200000001", id: "wamid.3", timestamp: "1765600000", type: "interactive", interactive: { button_reply: { id: "1", title: "Stop" } } },
        { from: "6281200000001", id: "wamid.4", timestamp: "1765600000", type: "image", image: { id: "media" } },
      ] }))).toEqual([
        { providerPhoneNumberId: "phone-1", providerMessageId: "wamid.1", phoneE164: "+6281200000001", text: "STOP", content: { kind: "TEXT", providerType: "text" }, occurredAt },
        { providerPhoneNumberId: "phone-1", providerMessageId: "wamid.2", phoneE164: "+6281200000001", text: "Berhenti", repliedToProviderMessageId: "wamid.out", content: { kind: "TEXT", providerType: "button" }, occurredAt },
        { providerPhoneNumberId: "phone-1", providerMessageId: "wamid.3", phoneE164: "+6281200000001", text: "Stop", content: { kind: "TEXT", providerType: "interactive" }, occurredAt },
        { providerPhoneNumberId: "phone-1", providerMessageId: "wamid.4", phoneE164: "+6281200000001", content: { kind: "IMAGE", providerType: "image", media: { providerMediaId: "media" } }, occurredAt },
      ]);
    });

    it("keeps a message whose sender is only a business-scoped user ID", () => {
      expect(provider.normalizeInboundMessages(webhook({ messages: [{ from_user_id: "ID.123", id: "wamid.1", timestamp: "1765600000", type: "text", text: { body: "STOP" } }] })))
        .toEqual([{ providerPhoneNumberId: "phone-1", providerMessageId: "wamid.1", providerUserId: "ID.123", text: "STOP", content: { kind: "TEXT", providerType: "text" }, occurredAt }]);
    });

    it("reads the sender's profile name and user ID from the matching contact", () => {
      expect(provider.normalizeInboundMessages(webhook({
        contacts: [
          { wa_id: "6281200000002", user_id: "ID.2", profile: { name: "Ani" } },
          { wa_id: "6281200000001", user_id: "ID.1", profile: { name: "Budi" } },
          { user_id: "ID.3", profile: { name: "Citra" } },
        ],
        messages: [
          { from: "6281200000001", id: "wamid.1", type: "text", text: { body: "a" } },
          { from_user_id: "ID.3", id: "wamid.2", type: "text", text: { body: "b" } },
        ],
      }))).toMatchObject([{ providerUserId: "ID.1", profileName: "Budi" }, { providerUserId: "ID.3", profileName: "Citra" }]);
    });

    it("does not borrow the name or user ID of another contact", () => {
      const [message] = provider.normalizeInboundMessages(webhook({
        contacts: [{ wa_id: "6281200000002", user_id: "ID.2", profile: { name: "Ani" } }],
        messages: [{ from: "6281200000001", id: "wamid.1", type: "text", text: { body: "a" } }],
      }));
      expect(message).not.toHaveProperty("providerUserId");
      expect(message).not.toHaveProperty("profileName");
    });

    it("describes media and leaves every other type as a placeholder", () => {
      const from = "6281200000001";
      const messages = provider.normalizeInboundMessages(webhook({ messages: [
        { from, id: "1", type: "document", document: { id: "m1", mime_type: "application/pdf", filename: "surat.pdf", caption: "STOP" } },
        { from, id: "2", type: "audio", audio: { id: "m2", mime_type: "audio/ogg", voice: true } },
        { from, id: "3", type: "location", location: { latitude: 1, longitude: 2 } },
        { from, id: "4", type: "image" },
        { from, id: "5" },
        { from, id: "6", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "x", title: "Jadwal" } } },
      ] }));
      expect(messages.map(({ content }) => content)).toEqual([
        { kind: "DOCUMENT", providerType: "document", media: { providerMediaId: "m1", mimeType: "application/pdf", fileName: "surat.pdf", caption: "STOP" } },
        { kind: "AUDIO", providerType: "audio", media: { providerMediaId: "m2", mimeType: "audio/ogg" } },
        { kind: "UNSUPPORTED", providerType: "location" },
        { kind: "UNSUPPORTED", providerType: "image" },
        { kind: "UNSUPPORTED", providerType: "unknown" },
        { kind: "TEXT", providerType: "interactive" },
      ]);
      expect(messages.map(({ text }) => text)).toEqual([undefined, undefined, undefined, undefined, undefined, "Jadwal"]);
    });

    it("does not lose a request because its timestamp is missing", () => {
      expect(provider.normalizeInboundMessages(webhook({ messages: [{ from: "6281200000001", id: "wamid.1", type: "text", text: { body: "STOP" } }] }))).toMatchObject([{ text: "STOP", occurredAt: expect.any(Date) }]);
      expect(provider.normalizeMarketingPreferences(webhook({ user_preferences: [{ wa_id: "6281200000001", category: "marketing_messages", value: "stop" }] }))).toMatchObject([{ value: "STOP" }]);
    });

    it("reads marketing stop and resume, with or without a phone number", () => {
      const item = { category: "marketing_messages", detail: "x", timestamp: 1_765_600_000 };
      expect(provider.normalizeMarketingPreferences(webhook({ user_preferences: [
        { ...item, wa_id: "6281200000001", value: "stop" },
        { ...item, user_id: "ID.123", value: "resume" },
        { ...item, wa_id: "6281200000001", value: "other" },
        { ...item, wa_id: "6281200000001", value: "stop", category: "something_else" },
      ] }))).toEqual([
        { providerPhoneNumberId: "phone-1", phoneE164: "+6281200000001", value: "STOP", occurredAt },
        { providerPhoneNumberId: "phone-1", providerUserId: "ID.123", value: "RESUME", occurredAt },
      ]);
    });

    it("ignores malformed payloads", () => {
      for (const payload of [null, {}, { entry: [null] }, webhook({ messages: [null, { id: 1 }], user_preferences: "x" }), { entry: [{ changes: [{ value: { messages: [{ id: "a", timestamp: "1" }] } }] }] }]) {
        expect(provider.normalizeInboundMessages(payload)).toEqual([]);
        expect(provider.normalizeMarketingPreferences(payload)).toEqual([]);
      }
    });
  });
});
