import { Prisma } from "@prisma/client";
import type { CampaignMessage } from "../../modules/campaigns/domain/personalization.js";
import { isStopRequest } from "../../modules/contacts/domain/opt-out.js";
import type {
  CampaignMessageStatus,
  CampaignThreadMessage,
  ConversationListQuery,
  ConversationRepository,
  ConversationSummary,
  InboundMediaDetails,
  InboundMessageStore,
  LastMessage,
  PurgeResult,
  StoredInboundMessage,
  StoreInboundResult,
  ThreadQuery,
} from "../../modules/conversations/domain/conversation.js";
import type { ConversationView } from "../../modules/conversations/domain/assignment.js";
import type { ConversationNote } from "../../modules/conversations/domain/context.js";
import type { NormalizedInboundMessage } from "../../modules/whatsapp/domain/provider.js";
import type { ReplyMessage } from "../../modules/conversations/domain/reply.js";
import { auditAssignment } from "./conversation-assignment-repository.js";
import { PrismaConversationReplyRepository } from "./conversation-reply-repository.js";
import type { DatabaseClient } from "./prisma-client.js";

type Transaction = Prisma.TransactionClient;
type SenderScope = { id: string; organizationId: string };
type ConversationRow = Prisma.ConversationGetPayload<object>;

const SENT_STATUSES: CampaignMessageStatus[] = ["SENDING", "UNKNOWN", "RETRYABLE", "SENT", "DELIVERED", "READ", "FAILED"];
const newestFirst = [{ occurredAt: "desc" }, { id: "desc" }] satisfies Prisma.ConversationMessageOrderByWithRelationInput[];

const labelSelect = { tag: { select: { id: true, name: true } } } satisfies Prisma.ContactTagSelect;
const noteSelect = { id: true, text: true, authorId: true, createdAt: true } satisfies Prisma.ConversationNoteSelect;

const messageSelect = { id: true, kind: true, providerType: true, text: true, media: true, occurredAt: true } satisfies Prisma.ConversationMessageSelect;
const summarySelect = {
  id: true,
  senderId: true,
  profileName: true,
  lastMessageAt: true,
  lastInboundAt: true,
  contact: { select: { id: true, phoneE164: true, name: true, tags: { select: labelSelect, orderBy: { tag: { name: "asc" } } } } },
  inboundCount: true,
  readCount: true,
  resolvedAt: true,
  waitingSince: true,
  assignee: { select: { id: true, name: true, email: true } },
  messages: { select: messageSelect, orderBy: newestFirst, take: 1 },
  replies: { select: { message: true, text: true, createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
} satisfies Prisma.ConversationSelect;

function toMessage({ media, ...row }: Prisma.ConversationMessageGetPayload<{ select: typeof messageSelect }>): StoredInboundMessage {
  // Written only by storeInbound.
  return { ...row, media: media as InboundMediaDetails | null };
}

function toSummary({ messages: [message], replies: [reply], readCount, resolvedAt, assignee, contact: contactRow, ...row }: Prisma.ConversationGetPayload<{ select: typeof summarySelect }>): ConversationSummary {
  const { tags, ...contact } = contactRow ?? { tags: [] };
  const inbound: LastMessage | null = message ? { direction: "INBOUND", kind: message.kind, text: message.text, occurredAt: message.occurredAt } : null;
  const outbound: LastMessage | null = reply
    ? { direction: "OUTBOUND", kind: (reply.message as ReplyMessage).kind === "text" ? "TEXT" : "TEMPLATE", text: reply.text, occurredAt: reply.createdAt }
    : null;
  const isReplyNewer = outbound !== null && (inbound === null || outbound.occurredAt > inbound.occurredAt);
  return {
    ...row,
    contact: contactRow ? contact as ConversationSummary["contact"] : null,
    labels: tags.map(({ tag }) => tag),
    unreadCount: Math.max(0, row.inboundCount - readCount),
    lastMessage: isReplyNewer ? outbound : inbound,
    status: resolvedAt ? "RESOLVED" : "OPEN",
    assignee: assignee && { id: assignee.id, name: assignee.name ?? assignee.email },
  };
}

/** Names the authors of notes: a team member's name or email; null for the development user. */
export async function withAuthors(
  database: Pick<DatabaseClient, "teamMember">,
  rows: ReadonlyArray<{ id: string; text: string; authorId: string; createdAt: Date }>,
): Promise<readonly ConversationNote[]> {
  const authorIds = [...new Set(rows.map(({ authorId }) => authorId))];
  const members = authorIds.length === 0 ? [] : await database.teamMember.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true, email: true } });
  const names = new Map(members.map(({ id, name, email }) => [id, name ?? email]));
  return rows.map(({ id, text, authorId, createdAt }) => ({ id, text, author: { id: authorId, name: names.get(authorId) ?? null }, occurredAt: createdAt }));
}

function viewFilter(view: ConversationView, memberId: string | undefined): Prisma.ConversationWhereInput {
  if (view === "all") return {};
  if (view === "resolved") return { resolvedAt: { not: null } };
  const open = { resolvedAt: null };
  if (view === "unassigned") return { ...open, assigneeId: null };
  if (view === "waiting") return { ...open, waitingSince: { not: null } };
  if (!memberId) throw new Error("The mine view needs a member.");
  return { ...open, assigneeId: memberId };
}

/** Matches a name, or a number as people write it: 0812…, 62812… or +62 812…. */
function searchFilter(search: string): Prisma.ConversationWhereInput {
  const contains = { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
  const digits = /^[\d\s+().-]+$/.test(search) ? search.replace(/\D/g, "") : "";
  const numbers = digits.length < 3 ? [] : [...new Set([digits, digits.replace(/^0/, "62")])];
  return {
    OR: [
      { profileName: contains },
      { contact: { name: contains } },
      ...numbers.map((number) => ({ contact: { phoneE164: { contains: number } } })),
    ],
  };
}

function earliest(...dates: ReadonlyArray<Date | null | undefined>): Date | null {
  const times = dates.flatMap((date) => date ? [date.getTime()] : []);
  return times.length > 0 ? new Date(Math.min(...times)) : null;
}

function latest(...dates: ReadonlyArray<Date | null | undefined>): Date | null {
  const times = dates.flatMap((date) => date ? [date.getTime()] : []);
  return times.length > 0 ? new Date(Math.max(...times)) : null;
}

export class PrismaConversationRepository implements ConversationRepository, InboundMessageStore {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string, { page, limit, search, view, memberId, labelId }: ConversationListQuery) {
    const where: Prisma.ConversationWhereInput = {
      organizationId,
      ...viewFilter(view, memberId),
      ...(search ? { AND: [searchFilter(search)] } : {}),
      ...(labelId ? { contact: { tags: { some: { tagId: labelId } } } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.database.conversation.findMany({ where, orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit, select: summarySelect }),
      this.database.conversation.count({ where }),
    ]);
    return { conversations: rows.map(toSummary), total };
  }

  async find(organizationId: string, conversationId: string): Promise<ConversationSummary | null> {
    const row = await this.database.conversation.findFirst({ where: { id: conversationId, organizationId }, select: summarySelect });
    return row && toSummary(row);
  }

  async markRead(organizationId: string, conversationId: string, count: number): Promise<void> {
    await this.database.conversation.updateMany({ where: { id: conversationId, organizationId, readCount: { lt: count }, inboundCount: { gte: count } }, data: { readCount: count } });
  }

  async listReplies(conversationId: string, query: ThreadQuery) {
    return new PrismaConversationReplyRepository(this.database).list(conversationId, query);
  }

  async listNotes(conversationId: string, { before, limit }: ThreadQuery): Promise<readonly ConversationNote[]> {
    const rows = await this.database.conversationNote.findMany({
      where: {
        conversationId,
        ...(before ? { OR: [{ createdAt: { lt: before.occurredAt } }, { createdAt: before.occurredAt, id: { lt: before.id } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select: noteSelect,
    });
    return withAuthors(this.database, rows);
  }

  async listInbound(conversationId: string, { before, limit }: ThreadQuery): Promise<readonly StoredInboundMessage[]> {
    const rows = await this.database.conversationMessage.findMany({
      where: {
        conversationId,
        ...(before ? { OR: [{ occurredAt: { lt: before.occurredAt } }, { occurredAt: before.occurredAt, id: { lt: before.id } }] } : {}),
      },
      orderBy: newestFirst,
      take: limit,
      select: messageSelect,
    });
    return rows.map(toMessage);
  }

  /** Read from the send outcomes, so the status is always current and nothing is stored twice. */
  async listCampaignMessages(
    { organizationId, senderId, contactId }: { organizationId: string; senderId: string; contactId: string },
    { before, limit }: ThreadQuery,
  ): Promise<readonly CampaignThreadMessage[]> {
    const recipients = await this.database.campaignRecipient.findMany({
      where: { recipientId: contactId, campaign: { organizationId, senderId } },
      select: { id: true },
    });
    if (recipients.length === 0) return [];
    const outcomes = await this.database.messageSendOutcome.findMany({
      where: {
        organizationId,
        recipientSnapshotId: { in: recipients.map(({ id }) => id) },
        status: { in: SENT_STATUSES },
        AND: [
          // Recipients without consent were never sent to.
          { OR: [{ failureClass: null }, { failureClass: { not: "POLICY_CONSENT" } }] },
          ...(before ? [{ OR: [{ createdAt: { lt: before.occurredAt } }, { createdAt: before.occurredAt, id: { lt: before.id } }] }] : []),
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select: { id: true, recipientSnapshotId: true, status: true, errorReason: true, createdAt: true },
    });
    const content = await this.campaignContent(organizationId, outcomes.map(({ recipientSnapshotId }) => recipientSnapshotId));
    return outcomes.flatMap((outcome) => {
      const sent = content.get(outcome.recipientSnapshotId);
      if (!sent) return [];
      return [{
        ...sent,
        id: outcome.id,
        status: outcome.status as CampaignMessageStatus,
        failureReason: outcome.status === "FAILED" ? outcome.errorReason : null,
        occurredAt: outcome.createdAt,
      }];
    });
  }

  private async campaignContent(organizationId: string, recipientSnapshotIds: readonly string[]) {
    const recipients = await this.database.campaignRecipient.findMany({
      where: { id: { in: [...recipientSnapshotIds] } },
      select: { id: true, variables: true, campaign: { select: { id: true, name: true, message: true } } },
    });
    const messages = recipients.map(({ id, variables, campaign }) => {
      // Both were validated by campaign authoring before they were stored.
      const message = campaign.message as CampaignMessage;
      const own = (variables ?? {}) as Record<string, string>;
      return {
        id,
        campaign: { id: campaign.id, name: campaign.name },
        message: message.kind === "template" ? { ...message, variables: { ...message.variables, ...own } } : message,
      };
    });
    const templateIds = messages.flatMap(({ message }) => message.kind === "template" ? [message.templateId] : []);
    const templates = templateIds.length === 0 ? [] : await this.database.messageTemplate.findMany({
      where: { organizationId, providerTemplateId: { in: templateIds } },
      select: { providerTemplateId: true, language: true, body: true },
    });
    return new Map(messages.map(({ id, campaign, message }) => {
      const template = message.kind === "template"
        ? templates.find((candidate) => candidate.providerTemplateId === message.templateId && candidate.language === message.language)
        : undefined;
      return [id, { campaign, message, templateBody: template?.body ?? null }] as const;
    }));
  }

  async storeInbound(message: NormalizedInboundMessage): Promise<StoreInboundResult> {
    const sender = await this.database.sender.findUnique({
      where: { providerPhoneNumberId: message.providerPhoneNumberId },
      select: { id: true, organizationId: true },
    });
    if (!sender) return "unknown_sender";
    return this.database.$transaction(async (transaction) => {
      // One message per sender at a time: finding, merging and creating conversations must not interleave.
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`conversation:${sender.id}`}, 0))`;
      const { providerMessageId } = message;
      if (await transaction.conversationMessage.findUnique({ where: { providerMessageId }, select: { id: true } })) return "duplicate";

      const contactId = await findOrCreateContact(transaction, sender, message);
      if (!contactId && !message.providerUserId) return "unidentified";
      const { id: conversationId, contactId: knownContactId } = await openConversation(transaction, sender, contactId, message);
      await transaction.conversationMessage.create({ data: { conversationId, organizationId: sender.organizationId, ...messageData(message) } });
      // The opt-out recorder ran first and may not have known this sender's contact yet.
      if (knownContactId && message.text !== undefined && isStopRequest(message.text)) {
        await recordStops(transaction, sender, knownContactId, [{ providerMessageId, recordedAt: new Date() }]);
      }
      return "stored";
    });
  }

  /** Deletes message content older than the cutoff, wherever the gateway keeps it. */
  async purgeBefore(cutoff: Date): Promise<PurgeResult> {
    const messages = await this.database.conversationMessage.deleteMany({ where: { occurredAt: { lt: cutoff } } });
    const replies = await this.database.conversationReply.deleteMany({ where: { createdAt: { lt: cutoff } } });
    const notes = await this.database.conversationNote.deleteMany({ where: { createdAt: { lt: cutoff } } });
    // One statement: PostgreSQL then rechecks the date of a conversation that a new message is just updating.
    const conversations = await this.database.$executeRaw`
      DELETE FROM "Conversation" AS conversation
      WHERE conversation."lastMessageAt" < ${cutoff.toISOString()}::timestamptz AT TIME ZONE 'UTC'
        AND NOT EXISTS (SELECT 1 FROM "ConversationMessage" AS message WHERE message."conversationId" = conversation."id")
        AND NOT EXISTS (SELECT 1 FROM "ConversationReply" AS reply WHERE reply."conversationId" = conversation."id")
        AND NOT EXISTS (SELECT 1 FROM "ConversationNote" AS note WHERE note."conversationId" = conversation."id")`;
    // The row stays: account events refer to it and its event ID recognizes redeliveries.
    const webhookPayloads = await this.database.webhookEvent.updateMany({
      where: { receivedAt: { lt: cutoff }, NOT: { payload: { equals: {} } } },
      data: { payload: {} },
    });
    return { messages: messages.count, replies: replies.count, notes: notes.count, conversations, webhookPayloads: webhookPayloads.count };
  }
}

function messageData(message: NormalizedInboundMessage) {
  const { media } = message.content;
  const { caption, ...details } = media ?? {};
  return {
    providerMessageId: message.providerMessageId,
    kind: message.content.kind,
    providerType: message.content.providerType,
    text: message.text ?? caption ?? null,
    ...(media ? { media: details } : {}),
    repliedToProviderMessageId: message.repliedToProviderMessageId ?? null,
    occurredAt: message.occurredAt,
  };
}

/** An unknown number becomes a contact without consent: writing to us is not an opt-in to marketing. */
async function findOrCreateContact(transaction: Transaction, { organizationId }: SenderScope, message: NormalizedInboundMessage): Promise<string | undefined> {
  if (message.phoneE164) {
    const contact = await transaction.contact.upsert({
      where: { organizationId_phoneE164: { organizationId, phoneE164: message.phoneE164 } },
      create: { organizationId, phoneE164: message.phoneE164 },
      update: {},
      select: { id: true },
    });
    return contact.id;
  }
  if (!message.repliedToProviderMessageId) return undefined;
  const outcome = await transaction.messageSendOutcome.findFirst({
    where: { organizationId, providerMessageId: message.repliedToProviderMessageId },
    select: { recipientId: true },
  });
  // The recipient is not a foreign key, so the contact may be gone.
  const contact = outcome && await transaction.contact.findFirst({ where: { id: outcome.recipientId, organizationId }, select: { id: true } });
  return contact?.id;
}

/** Finds or creates the sender's conversation with this person and records the new activity. */
async function openConversation(transaction: Transaction, sender: SenderScope, contactId: string | undefined, message: NormalizedInboundMessage): Promise<{ id: string; contactId: string | null }> {
  const { providerUserId, profileName, occurredAt } = message;
  const byContact = contactId
    ? await transaction.conversation.findUnique({ where: { senderId_contactId: { senderId: sender.id, contactId } } })
    : null;
  const byUser = providerUserId
    ? await transaction.conversation.findUnique({ where: { senderId_providerUserId: { senderId: sender.id, providerUserId } } })
    : null;
  const isAnotherContact = Boolean(byUser?.contactId && contactId && byUser.contactId !== contactId);
  if (byUser && isAnotherContact) await transaction.conversation.update({ where: { id: byUser.id }, data: { providerUserId: null } });
  const anonymous = byUser && !byUser.contactId ? byUser : null;
  if (anonymous && contactId) await applyEarlierStops(transaction, sender, anonymous.id, contactId);
  if (byContact && anonymous) await mergeInto(transaction, anonymous, byContact.id);

  const existing = byContact ?? (isAnotherContact ? null : byUser);
  const merged = byContact ? anonymous : null;
  const writtenAt = message.content.providerType === "system" ? null : occurredAt;
  const carriedOwner = merged?.assigneeId && !existing?.assigneeId ? merged.assigneeId : null;
  const data = {
    ...(contactId ? { contactId } : {}),
    ...(providerUserId ? { providerUserId } : {}),
    ...(profileName ? { profileName } : {}),
    lastMessageAt: latest(occurredAt, existing?.lastMessageAt, merged?.lastMessageAt) ?? occurredAt,
    lastInboundAt: latest(writtenAt, existing?.lastInboundAt, merged?.lastInboundAt),
    inboundCount: (existing?.inboundCount ?? 0) + (merged?.inboundCount ?? 0) + (writtenAt ? 1 : 0),
    ...(merged ? { readCount: { increment: merged.readCount } } : {}),
    // A customer writing again reopens the conversation; a WhatsApp notice does not.
    ...(writtenAt ? { resolvedAt: null, waitingSince: earliest(existing?.waitingSince, merged?.waitingSince) ?? writtenAt } : {}),
    // The owner of the merged conversation keeps it, unless the conversation already has one.
    ...(carriedOwner ? { assigneeId: carriedOwner } : {}),
  };
  const select = { id: true, contactId: true };
  const conversation = existing
    ? await transaction.conversation.update({ where: { id: existing.id }, data, select })
    : await transaction.conversation.create({ data: { ...data, readCount: 0, organizationId: sender.organizationId, senderId: sender.id }, select });
  const { organizationId } = sender;
  if (carriedOwner) await auditAssignment(transaction, organizationId, { conversationId: conversation.id, from: null, to: carriedOwner, actorId: null });
  if (writtenAt && existing?.resolvedAt) {
    await transaction.auditLog.create({ data: { organizationId, type: "conversation.status.changed", payload: { conversationId: conversation.id, status: "OPEN", actorId: null } } });
  }
  if (writtenAt) await releaseIfOwnerLeft(transaction, organizationId, conversation.id);
  return conversation;
}

/**
 * A resolved conversation keeps its owner; when it reopens after they left the team, it returns to the team.
 * Runs after the update: this transaction holds the row, so a deactivation still running waits and then releases it itself.
 */
async function releaseIfOwnerLeft(transaction: Transaction, organizationId: string, conversationId: string): Promise<void> {
  const row = await transaction.conversation.findUnique({ where: { id: conversationId }, select: { assigneeId: true, assignee: { select: { deactivatedAt: true } } } });
  if (!row?.assigneeId || !row.assignee?.deactivatedAt) return;
  await transaction.conversation.update({ where: { id: conversationId }, data: { assigneeId: null } });
  await auditAssignment(transaction, organizationId, { conversationId, from: row.assigneeId, to: null, actorId: null });
}

async function mergeInto(transaction: Transaction, source: ConversationRow, targetId: string): Promise<void> {
  // A reply being stored holds this row; after the lock it is visible below, and no new one can be added.
  await transaction.$executeRaw`SELECT 1 FROM "Conversation" WHERE "id" = ${source.id}::uuid FOR UPDATE`;
  await transaction.conversationMessage.updateMany({ where: { conversationId: source.id }, data: { conversationId: targetId } });
  await transaction.conversationReply.updateMany({ where: { conversationId: source.id }, data: { conversationId: targetId } });
  await transaction.conversation.delete({ where: { id: source.id } });
}

/** A STOP sent before the number was known applies from the time it was sent. */
async function applyEarlierStops(transaction: Transaction, sender: SenderScope, conversationId: string, contactId: string): Promise<void> {
  const messages = await transaction.conversationMessage.findMany({
    where: { conversationId, kind: "TEXT" },
    select: { providerMessageId: true, text: true, occurredAt: true },
  });
  const stops = messages.filter(({ text }) => text !== null && isStopRequest(text));
  await recordStops(transaction, sender, contactId, stops.map(({ providerMessageId, occurredAt }) => ({ providerMessageId, recordedAt: occurredAt })));
}

/** Uses the opt-out recorder's event ID, so a STOP that it already recorded is not recorded again. */
async function recordStops(
  transaction: Transaction,
  { id: senderId, organizationId }: SenderScope,
  contactId: string,
  stops: ReadonlyArray<{ providerMessageId: string; recordedAt: Date }>,
): Promise<void> {
  if (stops.length === 0) return;
  const request = { source: "whatsapp-keyword", status: "OPTED_OUT" as const };
  const recorded = await transaction.consent.createMany({
    data: stops.map(({ providerMessageId, recordedAt }) => ({
      ...request, contactId, organizationId, senderId, scope: "all", recordedAt, providerEventId: `message:${providerMessageId}`,
    })),
    skipDuplicates: true,
  });
  if (recorded.count === 0) return;
  await transaction.auditLog.create({ data: { organizationId, type: "consent.recorded", payload: { ...request, contactId, senderId } } });
}
