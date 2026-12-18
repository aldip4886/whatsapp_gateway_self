import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaConversationReplyRepository } from "../../src/adapters/database/conversation-reply-repository.js";
import { PrismaConversationRepository } from "../../src/adapters/database/conversation-repository.js";
import { ConversationService } from "../../src/modules/conversations/application/conversation-service.js";
import type { NewReply } from "../../src/modules/conversations/domain/reply.js";
import type { NormalizedInboundMessage, NormalizedStatusEvent } from "../../src/modules/whatsapp/domain/provider.js";

/** Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://... npm test */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("conversation replies on PostgreSQL", () => {
  let database: PrismaClient;
  let conversations: PrismaConversationRepository;
  let replies: PrismaConversationReplyRepository;
  let organizationId: string;
  let providerPhoneNumberId: string;
  let conversationId: string;

  beforeAll(() => {
    database = new PrismaClient({ datasourceUrl: url! });
    conversations = new PrismaConversationRepository(database);
    replies = new PrismaConversationReplyRepository(database);
  });
  afterAll(async () => { await database.$disconnect(); });
  beforeEach(async () => {
    providerPhoneNumberId = `phone-${randomUUID()}`;
    organizationId = (await database.organization.create({ data: { name: randomUUID() } })).id;
    const waba = await database.whatsAppBusinessAccount.create({ data: { organizationId, providerAccountId: randomUUID() } });
    await database.sender.create({ data: { organizationId, wabaId: waba.id, providerPhoneNumberId } });
    await receive({ phoneE164: "+6281200000001", profileName: "Budi 100%" });
    conversationId = (await database.conversation.findFirstOrThrow({ where: { organizationId } })).id;
  });

  const receive = (overrides: Partial<NormalizedInboundMessage> = {}) => conversations.storeInbound({
    providerPhoneNumberId, providerMessageId: `wamid.${randomUUID()}`, text: "Halo", content: { kind: "TEXT", providerType: "text" }, occurredAt: new Date(Date.now() - 60_000), ...overrides,
  });
  const newReply = (overrides: Partial<NewReply> = {}): NewReply =>
    ({ conversationId, organizationId, key: randomUUID(), authorId: randomUUID(), message: { kind: "text", body: "Baik" }, text: "Baik", ...overrides });
  async function create(overrides: Partial<NewReply> = {}) {
    const result = await replies.create(newReply(overrides));
    if (result.kind === "conflict") throw new Error("conflict");
    return result.reply;
  }
  const stored = (id: string) => database.conversationReply.findUniqueOrThrow({ where: { id } });
  const status = (value: NormalizedStatusEvent["status"], providerMessageId: string, errorCode?: number): NormalizedStatusEvent =>
    ({ status: value, providerMessageId, occurredAt: new Date(), ...(errorCode ? { errorCode } : {}) });
  const summary = async () => (await conversations.find(organizationId, conversationId))!;
  const search = async (text: string) => (await conversations.list(organizationId, { page: 1, limit: 10, view: "all", search: text })).total;

  it("creates one reply for requests with the same key at the same time", async () => {
    const reply = newReply();
    const results = await Promise.all(Array.from({ length: 5 }, () => replies.create(reply)));
    expect(results.filter(({ kind }) => kind === "created")).toHaveLength(1);
    expect(await database.conversationReply.count({ where: { conversationId } })).toBe(1);
    expect(await database.auditLog.count({ where: { organizationId, type: "conversation.reply.queued" } })).toBe(1);
    expect(JSON.stringify(await database.auditLog.findMany({ where: { organizationId } }))).not.toContain("Baik");
  });

  it("recognizes a repeated key and refuses it for another message or conversation", async () => {
    const message = { kind: "template" as const, templateId: "a", language: "id", variables: { "2": "x", "1": "y" } };
    const reply = newReply({ message: { ...message, parameterFormat: "POSITIONAL" } });
    await replies.create(reply);
    await expect(replies.findRepeated({ ...reply, message: { ...message, variables: { "1": "y", "2": "x" } } })).resolves.toMatchObject({ kind: "existing" });
    await expect(replies.findRepeated({ ...reply, message: { ...message, variables: { "1": "y", "2": "z" } } })).resolves.toEqual({ kind: "conflict" });
    await expect(replies.findRepeated({ ...reply, conversationId: randomUUID() })).resolves.toEqual({ kind: "conflict" });
    await expect(replies.findRepeated({ ...reply, organizationId: randomUUID() })).resolves.toBeNull();
  });

  it("appears in the thread and the list with its author", async () => {
    const member = await database.teamMember.create({ data: { organizationId, email: `${randomUUID()}@example.com`, name: "Ani", role: "AGENT" } });
    const reply = await create({ authorId: member.id });
    const { messages, replyWindow } = await new ConversationService(conversations).get({ userId: "u", organizationId, roles: ["AGENT"] }, conversationId, {});
    expect(messages).toMatchObject([{ id: reply.id, direction: "OUTBOUND", kind: "TEXT", text: "Baik", status: "QUEUED", author: { id: member.id, name: "Ani" } }, { direction: "INBOUND" }]);
    expect(replyWindow.remainingMs).toBeGreaterThan(23 * 3_600_000);
    expect(await summary()).toMatchObject({ lastMessage: { direction: "OUTBOUND", text: "Baik" }, lastMessageAt: reply.occurredAt });
  });

  it("lets one worker claim a reply", async () => {
    const { id } = await create();
    const claims = await Promise.all(Array.from({ length: 5 }, () => replies.claim(id)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    await replies.release(id);
    await expect(replies.claim(id)).resolves.toBe(true);
    await expect(replies.load(id)).resolves.toMatchObject({ message: { kind: "text", body: "Baik" }, target: { providerPhoneNumberId, isSenderActive: true, contact: { phoneE164: "+6281200000001" } } });
  });

  it("follows delivery statuses in any order, also before the send was recorded", async () => {
    const { id } = await create();
    const wamid = `wamid.${randomUUID()}`;
    await replies.claim(id);
    await expect(replies.recordStatus(status("DELIVERED", wamid), id)).resolves.toBe(true);
    await replies.markSent(id, wamid);
    expect(await stored(id)).toMatchObject({ status: "DELIVERED", providerMessageId: wamid });
    await replies.recordStatus(status("READ", wamid), undefined);
    await replies.recordStatus(status("DELIVERED", wamid), undefined);
    await replies.recordStatus(status("FAILED", wamid, 131026), undefined);
    expect(await stored(id)).toMatchObject({ status: "READ", failureCode: null });
    await expect(replies.recordStatus(status("SENT", "wamid.unknown"), undefined)).resolves.toBe(false);
  });

  it("keeps Meta's code of a failed delivery", async () => {
    const { id } = await create();
    await replies.claim(id);
    await replies.markSent(id, `wamid.${id}`);
    await replies.recordStatus(status("FAILED", `wamid.${id}`, 131026), id);
    expect((await replies.list(conversationId, { limit: 1 }))[0]).toMatchObject({ status: "FAILED", failureCode: "131026" });
  });

  it("finds replies that were lost or interrupted", async () => {
    const [waiting, sending] = [await create(), await create()];
    await replies.claim(sending.id);
    const later = new Date(Date.now() + 1_000);
    expect(await replies.listWaiting(later, 1_000)).toContain(waiting.id);
    expect(await replies.listWaiting(new Date(Date.now() - 60_000), 1_000)).not.toContain(waiting.id);
    await replies.markInterrupted(later);
    expect(await stored(sending.id)).toMatchObject({ status: "UNKNOWN" });
    await replies.recordStatus(status("DELIVERED", `wamid.${sending.id}`), sending.id);
    expect(await stored(sending.id)).toMatchObject({ status: "DELIVERED" });
  });

  it("counts unread messages for the team and never goes back", async () => {
    await receive({ phoneE164: "+6281200000001" });
    const seen = await summary();
    expect(seen).toMatchObject({ inboundCount: 2, unreadCount: 2 });
    await receive({ phoneE164: "+6281200000001" });
    await conversations.markRead(organizationId, conversationId, seen.inboundCount);
    expect(await summary()).toMatchObject({ unreadCount: 1 });
    await conversations.markRead(organizationId, conversationId, 1);
    await conversations.markRead(organizationId, conversationId, 99);
    await conversations.markRead(randomUUID(), conversationId, 3);
    expect(await summary()).toMatchObject({ unreadCount: 1 });
    await receive({ phoneE164: "+6281200000001", content: { kind: "UNSUPPORTED", providerType: "system" } });
    expect(await summary()).toMatchObject({ unreadCount: 1 });
  });

  it("finds conversations by name or number as people write it", async () => {
    await database.contact.updateMany({ where: { organizationId }, data: { name: "Ani Wijaya" } });
    for (const match of ["wijaya", "BUDI", "100%", "0812-0000", "+62 812 0000 0001", "62812", "0001"]) expect([match, await search(match)]).toEqual([match, 1]);
    for (const miss of ["dewi", "%", "_", "0813", "\\"]) expect([miss, miss === "%" ? 1 : 0]).toEqual([miss, await search(miss)]);
  });

  it("moves replies and unread counts when conversations are merged", async () => {
    await receive({ providerUserId: "ID.9" });
    const anonymous = await database.conversation.findFirstOrThrow({ where: { organizationId, providerUserId: "ID.9" } });
    await conversations.markRead(organizationId, anonymous.id, 1);
    const reply = await create({ conversationId: anonymous.id });
    await receive({ providerUserId: "ID.9", phoneE164: "+6281200000001" });
    expect((await stored(reply.id)).conversationId).toBe(conversationId);
    expect(await summary()).toMatchObject({ inboundCount: 3, unreadCount: 2 });
  });

  it("never loses an accepted reply when a merge happens at the same time", async () => {
    for (let round = 0; round < 15; round += 1) {
      const providerUserId = `ID.${randomUUID()}`;
      await receive({ providerUserId });
      const anonymous = await database.conversation.findFirstOrThrow({ where: { organizationId, providerUserId } });
      const [accepted] = await Promise.allSettled([create({ conversationId: anonymous.id }), receive({ providerUserId, phoneE164: "+6281200000001" })]);
      if (accepted.status === "fulfilled") expect((await stored(accepted.value.id)).conversationId).toBe(conversationId);
    }
  });
});
