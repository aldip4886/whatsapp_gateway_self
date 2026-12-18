import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaConversationContextRepository } from "../../src/adapters/database/conversation-context-repository.js";
import { PrismaConversationRepository } from "../../src/adapters/database/conversation-repository.js";
import { ConversationContextService } from "../../src/modules/conversations/application/conversation-context-service.js";
import { ConversationService } from "../../src/modules/conversations/application/conversation-service.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

/** Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://... npm test */
const url = process.env.TEST_DATABASE_URL;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 19, 3, minute));

describe.skipIf(!url)("conversation labels, notes and contact panel on PostgreSQL", () => {
  let database: PrismaClient;
  let organizationId: string;
  let senderId: string;
  let contactId: string;
  let conversationId: string;
  let agentId: string;
  let agent: AuthorizationContext;

  beforeAll(() => { database = new PrismaClient({ datasourceUrl: url! }); });
  afterAll(async () => { await database.$disconnect(); });
  beforeEach(async () => {
    organizationId = (await database.organization.create({ data: { name: randomUUID() } })).id;
    const waba = await database.whatsAppBusinessAccount.create({ data: { organizationId, providerAccountId: randomUUID() } });
    senderId = (await database.sender.create({ data: { organizationId, wabaId: waba.id, providerPhoneNumberId: `phone-${randomUUID()}` } })).id;
    contactId = (await database.contact.create({ data: { organizationId, phoneE164: "+6281200000001", name: "Budi" } })).id;
    conversationId = (await database.conversation.create({ data: { organizationId, senderId, contactId, lastMessageAt: at(0), lastInboundAt: at(0), inboundCount: 1 } })).id;
    agentId = (await database.teamMember.create({ data: { organizationId, email: `${randomUUID()}@example.com`, name: "Ani", role: "AGENT" } })).id;
    agent = { userId: agentId, organizationId, roles: ["AGENT"] };
  });

  const contextService = () => new ConversationContextService(new PrismaConversationContextRepository(database));
  const conversations = () => new ConversationService(new PrismaConversationRepository(database));

  it("labels the contact with a reused tag, removes it, and audits each real change", async () => {
    const existing = await database.tag.create({ data: { organizationId, name: "VIP", key: "vip" } });

    await expect(contextService().addLabel(agent, conversationId, "vip")).resolves.toEqual({ labels: [{ id: existing.id, name: "VIP" }] });
    await contextService().addLabel(agent, conversationId, "VIP");
    expect(await database.tag.count({ where: { organizationId } })).toBe(1);
    expect(await database.contactTag.findMany({ where: { contactId } })).toMatchObject([{ tagId: existing.id }]);

    await expect(contextService().removeLabel(agent, conversationId, existing.id)).resolves.toEqual({ labels: [] });
    await expect(contextService().removeLabel(agent, conversationId, existing.id)).resolves.toEqual({ labels: [] });
    expect(await database.tag.count({ where: { organizationId } })).toBe(1);

    const audits = await database.auditLog.findMany({ where: { organizationId }, orderBy: { createdAt: "asc" } });
    expect(audits.map(({ type }) => type)).toEqual(["conversation.label.added", "conversation.label.removed"]);
    expect(audits[0]!.payload).toMatchObject({ conversationId, contactId, tagId: existing.id, actorId: agentId });
  });

  it("filters the inbox by label and shows labels in the list", async () => {
    const other = (await database.contact.create({ data: { organizationId, phoneE164: "+6281200000002" } })).id;
    await database.conversation.create({ data: { organizationId, senderId, contactId: other, lastMessageAt: at(1) } });
    const { labels: [label] } = await contextService().addLabel(agent, conversationId, "Prioritas");

    const filtered = await conversations().list(agent, { label: label!.id });

    expect(filtered.conversations.map(({ id, labels }) => ({ id, labels }))).toEqual([{ id: conversationId, labels: [{ id: label!.id, name: "Prioritas" }] }]);
    expect((await conversations().list(agent, {})).total).toBe(2);
    await expect(contextService().listLabels(agent)).resolves.toEqual([{ id: label!.id, name: "Prioritas" }]);
  });

  it("refuses labels for conversations of another organization or without a contact", async () => {
    const anonymous = (await database.conversation.create({ data: { organizationId, senderId, providerUserId: randomUUID(), lastMessageAt: at(1) } })).id;
    await expect(contextService().addLabel(agent, anonymous, "VIP")).rejects.toThrow(/no phone number/);
    await expect(contextService().addLabel({ ...agent, organizationId: randomUUID() }, conversationId, "VIP")).rejects.toThrow("Conversation was not found.");
    const foreignTag = await database.tag.create({ data: { organizationId: (await database.organization.create({ data: { name: randomUUID() } })).id, name: "X", key: "x" } });
    await expect(contextService().removeLabel(agent, conversationId, foreignTag.id)).resolves.toEqual({ labels: [] });
  });

  it("stores a note with its author in the history, never as a reply, and audits it without its text", async () => {
    const note = await contextService().addNote(agent, conversationId, "Sudah ditelepon, minta jadwal ulang.");

    expect(note).toMatchObject({ text: "Sudah ditelepon, minta jadwal ulang.", author: { id: agentId, name: "Ani" } });
    expect(await database.conversationReply.count({ where: { conversationId } })).toBe(0);
    const { messages, conversation } = await conversations().get(agent, conversationId, {});
    expect(messages).toMatchObject([{ id: note.id, direction: "NOTE", author: { name: "Ani" } }]);
    // A note is not the team's answer: the customer is still waiting and the list preview is unchanged.
    expect(conversation.lastMessage).toBeNull();
    const [audit] = await database.auditLog.findMany({ where: { organizationId } });
    expect(audit).toMatchObject({ type: "conversation.note.added", payload: { conversationId, noteId: note.id, actorId: agentId } });
    expect(JSON.stringify(audit!.payload)).not.toContain("ditelepon");
  });

  it("shows the contact, labels, latest consent for the sender and campaign history", async () => {
    await database.consent.createMany({ data: [
      { contactId, organizationId, senderId, status: "OPTED_IN", source: "import", scope: "marketing", recordedAt: at(1) },
      { contactId, organizationId, senderId, status: "OPTED_OUT", source: "whatsapp_keyword", scope: "marketing", recordedAt: at(2) },
      { contactId, organizationId, senderId: randomUUID(), status: "OPTED_IN", source: "import", scope: "marketing", recordedAt: at(3) },
    ] });
    await contextService().addLabel(agent, conversationId, "VIP");
    const campaign = await database.campaign.create({ data: { organizationId, senderId, name: "Undangan", state: "COMPLETED", message: { kind: "text", body: "Halo" }, createdAt: at(1) } });
    const recipient = await database.campaignRecipient.create({ data: { campaignId: campaign.id, recipientId: contactId, phoneE164: "+6281200000001", createdAt: at(1) } });
    await database.messageSendOutcome.create({ data: { idempotencyKey: randomUUID(), campaignId: campaign.id, organizationId, recipientSnapshotId: recipient.id, recipientId: contactId, status: "DELIVERED", createdAt: at(2) } });
    const unsent = await database.campaign.create({ data: { organizationId, senderId, name: "Pengingat", state: "SCHEDULED", message: { kind: "text", body: "Ingat" }, createdAt: at(3) } });
    await database.campaignRecipient.create({ data: { campaignId: unsent.id, recipientId: contactId, phoneE164: "+6281200000001", createdAt: at(3) } });

    const panel = await contextService().panel(agent, conversationId);

    expect(panel).toMatchObject({
      conversationId,
      contact: { id: contactId, name: "Budi", phoneE164: "+6281200000001" },
      labels: [{ name: "VIP" }],
      consent: { status: "OPTED_OUT", source: "whatsapp_keyword", recordedAt: at(2) },
      campaigns: [
        { campaign: { id: unsent.id, name: "Pengingat" }, status: null, at: at(3) },
        { campaign: { id: campaign.id, name: "Undangan" }, status: "DELIVERED", at: at(2) },
      ],
    });
  });

  it("removes notes past the retention period", async () => {
    const old = new Date("2001-01-01T00:00:00.000Z");
    await database.conversationNote.create({ data: { conversationId, organizationId, authorId: agentId, text: "lama", createdAt: old } });
    await contextService().addNote(agent, conversationId, "baru");

    // Another test may purge the same database at the same time, so only the result is checked.
    await new PrismaConversationRepository(database).purgeBefore(new Date("2001-06-01T00:00:00.000Z"));

    expect((await database.conversationNote.findMany({ where: { conversationId } })).map(({ text }) => text)).toEqual(["baru"]);
  });
});
