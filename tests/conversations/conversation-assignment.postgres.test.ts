import { randomUUID } from "node:crypto";
import { PrismaClient, type TeamRole } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaConversationAssignmentRepository } from "../../src/adapters/database/conversation-assignment-repository.js";
import { PrismaConversationReplyRepository } from "../../src/adapters/database/conversation-reply-repository.js";
import { PrismaConversationRepository } from "../../src/adapters/database/conversation-repository.js";
import { PrismaTeamRepository } from "../../src/adapters/database/team-repository.js";
import type { ConversationView } from "../../src/modules/conversations/domain/assignment.js";
import type { NormalizedInboundMessage } from "../../src/modules/whatsapp/domain/provider.js";

/** Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://... npm test */
const url = process.env.TEST_DATABASE_URL;
const eligibleRoles = ["ADMIN", "AGENT"] as const;

describe.skipIf(!url)("conversation assignment on PostgreSQL", () => {
  let database: PrismaClient;
  let conversations: PrismaConversationRepository;
  let assignments: PrismaConversationAssignmentRepository;
  let replies: PrismaConversationReplyRepository;
  let team: PrismaTeamRepository;
  let organizationId: string;
  let providerPhoneNumberId: string;
  let conversationId: string;
  let ani: string;
  let budi: string;
  let admin: string;

  beforeAll(() => {
    database = new PrismaClient({ datasourceUrl: url! });
    conversations = new PrismaConversationRepository(database);
    assignments = new PrismaConversationAssignmentRepository(database);
    replies = new PrismaConversationReplyRepository(database);
    team = new PrismaTeamRepository(database);
  });
  afterAll(async () => { await database.$disconnect(); });
  beforeEach(async () => {
    providerPhoneNumberId = `phone-${randomUUID()}`;
    organizationId = (await database.organization.create({ data: { name: randomUUID() } })).id;
    const waba = await database.whatsAppBusinessAccount.create({ data: { organizationId, providerAccountId: randomUUID() } });
    await database.sender.create({ data: { organizationId, wabaId: waba.id, providerPhoneNumberId } });
    ani = await member("AGENT", "Ani");
    budi = await member("AGENT", "Budi");
    admin = await member("ADMIN", "Admin");
    await receive("+6281200000001");
    conversationId = (await database.conversation.findFirstOrThrow({ where: { organizationId } })).id;
  });

  async function member(role: TeamRole, name: string, organization = organizationId): Promise<string> {
    const row = await database.teamMember.create({ data: { organizationId: organization, email: `${randomUUID()}@example.com`, name, role, googleSubject: randomUUID() } });
    return row.id;
  }
  const receive = (phoneE164: string, overrides: Partial<NormalizedInboundMessage> = {}) => conversations.storeInbound({
    providerPhoneNumberId, providerMessageId: `wamid.${randomUUID()}`, phoneE164, text: "Halo", content: { kind: "TEXT", providerType: "text" }, occurredAt: new Date(), ...overrides,
  });
  /** A WhatsApp system notice, which has no text. */
  const notice = (phoneE164: string) => conversations.storeInbound({
    providerPhoneNumberId, providerMessageId: `wamid.${randomUUID()}`, phoneE164, content: { kind: "UNSUPPORTED", providerType: "system" }, occurredAt: new Date(),
  });
  const assign = (assigneeId: string | null, expectedAssigneeId: string | null, actorId = ani, id = conversationId) =>
    assignments.assign({ organizationId, conversationId: id, actorId, assigneeId, expectedAssigneeId, eligibleRoles });
  const summary = async (id = conversationId) => (await conversations.find(organizationId, id))!;
  const view = async (name: ConversationView, memberId = ani) =>
    (await conversations.list(organizationId, { page: 1, limit: 10, view: name, memberId })).conversations.map(({ id }) => id);
  const reply = (authorId: string) => replies.create({ conversationId, organizationId, key: randomUUID(), authorId, message: { kind: "text", body: "Baik" }, text: "Baik" });
  const assignmentAudits = () => database.auditLog.findMany({ where: { organizationId, type: "conversation.assignment.changed" }, orderBy: { createdAt: "asc" } });

  it("lets only one of two agents take a conversation at the same time, and shows the other the owner", async () => {
    const results = await Promise.all([assign(ani, null, ani), assign(budi, null, budi)]);
    const winner = results.find(({ kind }) => kind === "assigned");
    const loser = results.find(({ kind }) => kind === "stale");
    expect(winner).toBeDefined();
    expect(loser).toEqual({ kind: "stale", assignee: winner!.kind === "assigned" ? winner!.assignee : null });
    expect((await summary()).assignee).toEqual(winner!.kind === "assigned" ? winner!.assignee : null);
    expect(await assignmentAudits()).toHaveLength(1);
  });

  it("reassigns and unassigns, auditing who changed what", async () => {
    await assign(ani, null);
    await expect(assign(budi, ani, admin)).resolves.toEqual({ kind: "assigned", assignee: { id: budi, name: "Budi" } });
    await expect(assign(null, budi, budi)).resolves.toEqual({ kind: "assigned", assignee: null });
    await expect(assign(null, null)).resolves.toEqual({ kind: "assigned", assignee: null });
    expect((await assignmentAudits()).map(({ payload }) => payload)).toEqual([
      { conversationId, from: null, to: ani, actorId: ani },
      { conversationId, from: ani, to: budi, actorId: admin },
      { conversationId, from: budi, to: null, actorId: budi },
    ]);
  });

  it("refuses members who are deactivated, cannot answer conversations or belong elsewhere", async () => {
    const analyst = await member("ANALYST", "Analis");
    const stranger = await member("AGENT", "Lain", (await database.organization.create({ data: { name: randomUUID() } })).id);
    await team.deactivate({ organizationId, memberId: budi, actorId: admin });
    for (const assigneeId of [budi, analyst, stranger, randomUUID()]) await expect(assign(assigneeId, null)).resolves.toEqual({ kind: "invalid_assignee" });
    await expect(assign(ani, null, ani, randomUUID())).resolves.toEqual({ kind: "not_found" });
    expect((await summary()).assignee).toBeNull();
  });

  it("filters by unassigned, mine, waiting and resolved", async () => {
    await receive("+6281200000002");
    const other = (await database.conversation.findFirstOrThrow({ where: { organizationId, id: { not: conversationId } } })).id;
    await assign(ani, null);
    expect(await view("mine")).toEqual([conversationId]);
    expect(await view("mine", budi)).toEqual([]);
    expect(await view("unassigned")).toEqual([other]);
    expect((await view("waiting")).sort()).toEqual([conversationId, other].sort());

    await reply(ani);
    expect(await view("waiting")).toEqual([other]);
    expect((await summary()).waitingSince).toBeNull();
    await expect(assignments.setStatus({ organizationId, conversationId: other, actorId: ani, status: "RESOLVED" })).resolves.toBe(true);
    expect(await view("resolved")).toEqual([other]);
    expect(await view("unassigned")).toEqual([]);
    expect(await view("waiting")).toEqual([]);
    expect(await view("all")).toHaveLength(2);
    await expect(assignments.setStatus({ organizationId, conversationId: randomUUID(), actorId: ani, status: "OPEN" })).resolves.toBe(false);
  });

  it("reopens a resolved conversation when the customer writes again, but not for a WhatsApp notice", async () => {
    await assign(ani, null);
    await assignments.setStatus({ organizationId, conversationId, actorId: ani, status: "RESOLVED" });
    expect((await summary()).status).toBe("RESOLVED");
    await notice("+6281200000001");
    expect((await summary()).status).toBe("RESOLVED");
    await receive("+6281200000001");
    expect(await summary()).toMatchObject({ status: "OPEN", assignee: { id: ani, name: "Ani" } });
    expect((await summary()).waitingSince).not.toBeNull();
    expect((await database.auditLog.findMany({ where: { organizationId, type: "conversation.status.changed" } })).map(({ payload }) => payload))
      .toEqual([{ conversationId, status: "RESOLVED", actorId: ani }, { conversationId, status: "OPEN", actorId: null }]);
  });

  it("assigns an unassigned conversation to the agent who replies first, and only then", async () => {
    await reply(randomUUID());
    expect((await summary()).assignee).toBeNull();
    await reply(ani);
    await reply(budi);
    expect((await summary()).assignee).toEqual({ id: ani, name: "Ani" });
    expect((await assignmentAudits()).map(({ payload }) => payload)).toEqual([{ conversationId, from: null, to: ani, actorId: ani }]);
  });

  it("returns a deactivated member's open conversations to unassigned and keeps resolved ones", async () => {
    await receive("+6281200000002");
    const resolved = (await database.conversation.findFirstOrThrow({ where: { organizationId, id: { not: conversationId } } })).id;
    await assign(budi, null);
    await assign(budi, null, budi, resolved);
    await assignments.setStatus({ organizationId, conversationId: resolved, actorId: budi, status: "RESOLVED" });

    await team.deactivate({ organizationId, memberId: budi, actorId: admin });
    expect((await summary()).assignee).toBeNull();
    expect((await summary(resolved)).assignee).toEqual({ id: budi, name: "Budi" });
    expect((await assignmentAudits()).at(-1)?.payload).toEqual({ conversationId, from: budi, to: null, actorId: admin });

    await receive("+6281200000002");
    expect(await summary(resolved)).toMatchObject({ status: "OPEN", assignee: null });
    expect((await assignmentAudits()).at(-1)?.payload).toEqual({ conversationId: resolved, from: budi, to: null, actorId: null });
  });

  it("returns the open conversations of a member whose new role cannot answer them", async () => {
    await assign(ani, null);
    await team.changeRole({ organizationId, memberId: ani, actorId: admin, role: "ADMIN" });
    expect((await summary()).assignee).toEqual({ id: ani, name: "Ani" });
    await team.changeRole({ organizationId, memberId: ani, actorId: admin, role: "ANALYST" });
    expect((await summary()).assignee).toBeNull();
    expect((await assignmentAudits()).at(-1)?.payload).toEqual({ conversationId, from: ani, to: null, actorId: admin });
  });

  it("keeps the owner of an anonymous conversation when it joins the contact's conversation", async () => {
    const providerUserId = `user-${randomUUID()}`;
    await conversations.storeInbound({ providerPhoneNumberId, providerMessageId: `wamid.${randomUUID()}`, providerUserId, text: "Halo", content: { kind: "TEXT", providerType: "text" }, occurredAt: new Date() });
    const anonymous = (await database.conversation.findFirstOrThrow({ where: { organizationId, providerUserId } })).id;
    await assign(budi, null, budi, anonymous);
    await receive("+6281200000001", { providerUserId });
    expect(await database.conversation.count({ where: { id: anonymous } })).toBe(0);
    expect((await summary()).assignee).toEqual({ id: budi, name: "Budi" });
    expect((await assignmentAudits()).at(-1)?.payload).toEqual({ conversationId, from: null, to: budi, actorId: null });
  });

  it("lists the members who can answer conversations", async () => {
    await member("CAMPAIGN_MANAGER", "Manajer");
    await team.deactivate({ organizationId, memberId: budi, actorId: admin });
    expect(await assignments.listAssignees(organizationId, eligibleRoles)).toEqual([{ id: admin, name: "Admin" }, { id: ani, name: "Ani" }]);
  });
});
