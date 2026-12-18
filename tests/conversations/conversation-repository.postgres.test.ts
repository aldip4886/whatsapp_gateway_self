import { randomUUID } from "node:crypto";
import { PrismaClient, type MessageSendStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaConversationRepository } from "../../src/adapters/database/conversation-repository.js";
import { ConversationService } from "../../src/modules/conversations/application/conversation-service.js";
import type { NormalizedInboundMessage } from "../../src/modules/whatsapp/domain/provider.js";

/** Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://... npm test */
const url = process.env.TEST_DATABASE_URL;
const phoneE164 = "+6281200000001";
const at = (minute: number) => new Date(Date.UTC(2026, 11, 17, 3, minute));

describe.skipIf(!url)("conversations on PostgreSQL", () => {
  let database: PrismaClient;
  let store: PrismaConversationRepository;
  let organizationId: string;
  let senderId: string;
  let providerPhoneNumberId: string;

  beforeAll(() => {
    database = new PrismaClient({ datasourceUrl: url! });
    store = new PrismaConversationRepository(database);
  });
  afterAll(async () => { await database.$disconnect(); });
  beforeEach(async () => {
    providerPhoneNumberId = `phone-${randomUUID()}`;
    organizationId = (await database.organization.create({ data: { name: randomUUID() } })).id;
    const waba = await database.whatsAppBusinessAccount.create({ data: { organizationId, providerAccountId: randomUUID() } });
    senderId = (await database.sender.create({ data: { organizationId, wabaId: waba.id, providerPhoneNumberId } })).id;
  });

  const message = (overrides: Partial<NormalizedInboundMessage> = {}): NormalizedInboundMessage => ({
    providerPhoneNumberId,
    providerMessageId: `wamid.${randomUUID()}`,
    text: "Halo",
    content: { kind: "TEXT", providerType: "text" },
    occurredAt: at(0),
    ...overrides,
  });
  const withoutText = (content: NormalizedInboundMessage["content"], minute = 0): NormalizedInboundMessage => {
    const { text: _text, ...rest } = message({ phoneE164, content, occurredAt: at(minute) });
    return rest;
  };
  const conversations = () => database.conversation.findMany({ where: { organizationId }, include: { messages: { orderBy: { occurredAt: "asc" } } } });
  const firstPage = () => store.list(organizationId, { page: 1, limit: 10, view: "all" });
  const thread = (conversationId: string) =>
    new ConversationService(store).get({ userId: "user", organizationId, roles: ["ADMIN"] }, conversationId, {});

  it("stores a redelivered message once, also when deliveries run at the same time", async () => {
    const delivery = message({ phoneE164 });

    const results = await Promise.all(Array.from({ length: 5 }, () => store.storeInbound(delivery)));

    expect(results.filter((result) => result === "stored")).toHaveLength(1);
    expect(await conversations()).toMatchObject([{ messages: [{ providerMessageId: delivery.providerMessageId, text: "Halo" }] }]);
  });

  it("keeps one conversation when a new contact sends several messages at once", async () => {
    await Promise.all(Array.from({ length: 5 }, (_, minute) => store.storeInbound(message({ phoneE164, occurredAt: at(minute) }))));

    const [conversation, ...others] = await conversations();
    expect(others).toEqual([]);
    expect(conversation!.messages).toHaveLength(5);
    expect(conversation!.lastMessageAt).toEqual(at(4));
  });

  it("orders late arrivals by provider time and keeps the latest activity", async () => {
    await store.storeInbound(message({ phoneE164, text: "kedua", occurredAt: at(5) }));
    await store.storeInbound(message({ phoneE164, text: "pertama", occurredAt: at(1) }));

    const [conversation] = await conversations();
    expect(conversation).toMatchObject({ lastMessageAt: at(5), lastInboundAt: at(5) });
    expect((await thread(conversation!.id)).messages.map(({ text }) => text)).toEqual(["kedua", "pertama"]);
    expect((await firstPage()).conversations[0]!.lastMessage).toMatchObject({ text: "kedua" });
  });

  it("creates a contact without consent for an unknown number", async () => {
    await store.storeInbound(message({ phoneE164, profileName: "Budi" }));

    const [contact] = await database.contact.findMany({ where: { organizationId }, include: { consents: true } });
    expect(contact).toMatchObject({ phoneE164, name: null, consents: [] });
    expect((await firstPage()).conversations).toMatchObject([{ contact: { id: contact!.id, phoneE164 }, profileName: "Budi" }]);
  });

  it("stores media details and a placeholder for unsupported types", async () => {
    await store.storeInbound(withoutText({ kind: "IMAGE", providerType: "image", media: { providerMediaId: "media-1", mimeType: "image/jpeg", caption: "Foto" } }));
    await store.storeInbound(withoutText({ kind: "UNSUPPORTED", providerType: "location" }, 1));

    expect((await conversations())[0]!.messages).toMatchObject([
      { kind: "IMAGE", text: "Foto", media: { providerMediaId: "media-1", mimeType: "image/jpeg" } },
      { kind: "UNSUPPORTED", providerType: "location", text: null },
    ]);
  });

  it("does not count a system notice as the customer writing", async () => {
    await store.storeInbound(withoutText({ kind: "UNSUPPORTED", providerType: "system" }));

    expect(await conversations()).toMatchObject([{ lastInboundAt: null, lastMessageAt: at(0) }]);
  });

  describe("a sender without a phone number", () => {
    const providerUserId = "ID.123";

    it("gets a conversation of its own without a contact", async () => {
      await store.storeInbound(message({ providerUserId, text: "satu" }));
      await store.storeInbound(message({ providerUserId, text: "dua", occurredAt: at(1) }));

      expect(await conversations()).toMatchObject([{ contactId: null, providerUserId, messages: [{ text: "satu" }, { text: "dua" }] }]);
      expect(await database.contact.count({ where: { organizationId } })).toBe(0);
    });

    it("is recognized once the number is known", async () => {
      await store.storeInbound(message({ providerUserId }));
      await store.storeInbound(message({ providerUserId, phoneE164, occurredAt: at(1) }));
      await store.storeInbound(message({ providerUserId, occurredAt: at(2) }));

      expect(await conversations()).toMatchObject([{ contactId: expect.any(String), messages: [{}, {}, {}] }]);
    });

    it("is merged into the conversation that already exists for the number", async () => {
      await store.storeInbound(message({ phoneE164, text: "lama" }));
      await store.storeInbound(message({ providerUserId, text: "tanpa nomor", occurredAt: at(5) }));
      await store.storeInbound(message({ providerUserId, phoneE164, text: "baru", occurredAt: at(2) }));

      expect(await conversations()).toMatchObject([
        { providerUserId, lastMessageAt: at(5), lastInboundAt: at(5), messages: [{ text: "lama" }, { text: "baru" }, { text: "tanpa nomor" }] },
      ]);
    });

    it("applies an earlier STOP once the number is known, unless consent is newer", async () => {
      await store.storeInbound(message({ providerUserId, text: "STOP" }));
      const contact = await database.contact.create({ data: { organizationId, phoneE164 } });
      const optIn = (recordedAt: Date) => database.consent.create({
        data: { contactId: contact.id, organizationId, senderId, status: "OPTED_IN", source: "test", scope: "marketing", recordedAt },
      });
      const latest = () => database.consent.findFirst({ where: { contactId: contact.id }, orderBy: { recordedAt: "desc" } });
      await optIn(at(-10));

      await store.storeInbound(message({ providerUserId, phoneE164, occurredAt: at(3) }));

      expect(await latest()).toMatchObject({ status: "OPTED_OUT", source: "whatsapp-keyword", recordedAt: at(0) });
      await optIn(at(1));
      expect(await latest()).toMatchObject({ status: "OPTED_IN" });
    });

    it("is opted out by a STOP even if the contact became known only while it was processed", async () => {
      await store.storeInbound(message({ providerUserId, phoneE164 }));
      const stop = message({ providerUserId, text: "STOP", occurredAt: at(1) });

      await store.storeInbound(stop);
      await store.storeInbound(stop);

      expect(await database.consent.findMany({ where: { organizationId } })).toMatchObject([
        { status: "OPTED_OUT", source: "whatsapp-keyword", providerEventId: `message:${stop.providerMessageId}` },
      ]);
      expect(await database.auditLog.count({ where: { organizationId, type: "consent.recorded" } })).toBe(1);
    });

    it("moves with the user ID when it appears with another number", async () => {
      await store.storeInbound(message({ providerUserId, phoneE164 }));
      await store.storeInbound(message({ providerUserId, phoneE164: "+6281200000002", occurredAt: at(1) }));
      await store.storeInbound(message({ providerUserId, occurredAt: at(2) }));

      const rows = await conversations();
      expect(rows.find((row) => row.providerUserId === providerUserId)?.messages).toHaveLength(2);
      expect(rows.find((row) => row.providerUserId === null)?.messages).toHaveLength(1);
    });
  });

  it("reports messages it cannot place", async () => {
    await expect(store.storeInbound(message({ providerPhoneNumberId: "other", phoneE164 }))).resolves.toBe("unknown_sender");
    await expect(store.storeInbound(message())).resolves.toBe("unidentified");
  });

  describe("campaign messages", () => {
    async function send(contactId: string, status: MessageSendStatus, options: { failureClass?: string; senderId?: string; minute?: number } = {}) {
      const campaign = await database.campaign.create({
        data: {
          organizationId,
          senderId: options.senderId ?? senderId,
          state: "COMPLETED",
          name: "Undangan",
          message: { kind: "template", templateId: "undangan", language: "id", variables: { "1": { field: "name" }, "2": "Senin" } },
          recipients: { create: { recipientId: contactId, phoneE164, variables: { "1": "Budi" } } },
        },
        include: { recipients: true },
      });
      return database.messageSendOutcome.create({
        data: {
          idempotencyKey: randomUUID(),
          campaignId: campaign.id,
          organizationId,
          recipientSnapshotId: campaign.recipients[0]!.id,
          recipientId: contactId,
          status,
          providerMessageId: `wamid.${randomUUID()}`,
          createdAt: at(options.minute ?? -5),
          ...(options.failureClass ? { failureClass: options.failureClass } : {}),
        },
      });
    }

    it("appear with their current delivery status, but not when they were never sent", async () => {
      await database.messageTemplate.create({
        data: {
          organizationId, providerTemplateId: "undangan", name: "undangan", category: "UTILITY", language: "id", status: "APPROVED",
          variables: ["1", "2"], body: "Halo {{1}}, hadir {{2}}.",
        },
      });
      await store.storeInbound(message({ phoneE164 }));
      const [conversation] = await conversations();
      const contactId = conversation!.contactId!;
      const sent = await send(contactId, "SENT");
      await send(contactId, "FAILED", { minute: -4 });
      await send(contactId, "FAILED", { failureClass: "POLICY_CONSENT" });
      await send(contactId, "CANCELLED");
      await send(contactId, "SENT", { senderId: randomUUID() });

      const { messages } = await thread(conversation!.id);
      expect(messages).toHaveLength(3);
      expect(messages).toMatchObject([
        { direction: "INBOUND" },
        { direction: "OUTBOUND", status: "FAILED" },
        { direction: "OUTBOUND", status: "SENT", text: "Halo Budi, hadir Senin.", campaign: { name: "Undangan" } },
      ]);

      await database.messageSendOutcome.update({ where: { id: sent.id }, data: { status: "READ" } });
      expect((await thread(conversation!.id)).messages[2]).toMatchObject({ status: "READ" });
    });

    it("identify a sender without a number or user ID through the message they reply to", async () => {
      const contact = await database.contact.create({ data: { organizationId, phoneE164 } });
      const outcome = await send(contact.id, "READ");

      await expect(store.storeInbound(message({ repliedToProviderMessageId: outcome.providerMessageId! }))).resolves.toBe("stored");

      expect(await conversations()).toMatchObject([{ contactId: contact.id }]);
    });
  });

  it("hides other organizations", async () => {
    await store.storeInbound(message({ phoneE164 }));
    const [conversation] = await conversations();

    await expect(store.list(randomUUID(), { page: 1, limit: 10, view: "all" })).resolves.toEqual({ conversations: [], total: 0 });
    await expect(store.find(randomUUID(), conversation!.id)).resolves.toBeNull();
  });

  it("removes message content past the retention period, including the raw webhooks", async () => {
    // Long before anything the other tests create in this database.
    const old = new Date("2001-01-01T00:00:00.000Z");
    const cutoff = new Date("2001-06-01T00:00:00.000Z");
    const recent = new Date("2001-07-01T00:00:00.000Z");
    await store.storeInbound(message({ phoneE164: "+6281200000002", occurredAt: old }));
    await store.storeInbound(message({ phoneE164, text: "lama", occurredAt: old }));
    await store.storeInbound(message({ phoneE164, text: "baru", occurredAt: recent }));
    const expiring = await database.conversation.findFirstOrThrow({ where: { organizationId, contact: { phoneE164: "+6281200000002" } } });
    await database.conversationReply.create({ data: { conversationId: expiring.id, organizationId, key: randomUUID(), authorId: randomUUID(), message: { kind: "text", body: "lama" }, text: "lama", status: "SENT", createdAt: old } });
    const webhook = (receivedAt: Date) => database.webhookEvent.create({
      data: { provider: "whatsapp", providerEventId: randomUUID(), payload: { text: "rahasia" }, receivedAt, processedAt: receivedAt },
    });
    const oldWebhook = await webhook(old);
    const recentWebhook = await webhook(recent);

    // Notes are checked by the notes test, which runs at the same time against this database.
    await expect(store.purgeBefore(cutoff)).resolves.toMatchObject({ messages: 2, replies: 1, conversations: 1, webhookPayloads: 1 });
    await expect(store.purgeBefore(cutoff)).resolves.toMatchObject({ messages: 0, replies: 0, conversations: 0, webhookPayloads: 0 });

    expect(await conversations()).toMatchObject([{ messages: [{ text: "baru" }] }]);
    expect(await database.webhookEvent.findUnique({ where: { id: oldWebhook.id } })).toMatchObject({ payload: {}, providerEventId: oldWebhook.providerEventId });
    expect(await database.webhookEvent.findUnique({ where: { id: recentWebhook.id } })).toMatchObject({ payload: { text: "rahasia" } });

    await database.webhookEvent.deleteMany({ where: { id: { in: [oldWebhook.id, recentWebhook.id] } } });
    await database.conversation.deleteMany({ where: { organizationId } });
  });
});
