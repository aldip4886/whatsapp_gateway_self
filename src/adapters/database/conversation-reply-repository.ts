import { isDeepStrictEqual } from "node:util";
import { Prisma } from "@prisma/client";
import type { ConversationReply, NewReply, ReplyDeliveryStore, ReplyMessage, ReplyStatus, ReplyStore, ReplyTarget } from "../../modules/conversations/domain/reply.js";
import type { ThreadQuery } from "../../modules/conversations/domain/conversation.js";
import type { NormalizedStatusEvent } from "../../modules/whatsapp/domain/provider.js";
import { auditAssignment, lockActiveMember } from "./conversation-assignment-repository.js";
import type { DatabaseClient } from "./prisma-client.js";

type ReplyRow = Prisma.ConversationReplyGetPayload<object>;

const targetSelect = {
  organizationId: true,
  senderId: true,
  lastInboundAt: true,
  contact: { select: { id: true, phoneE164: true } },
  sender: { select: { providerPhoneNumberId: true, isActive: true } },
} satisfies Prisma.ConversationSelect;

/** A webhook may only move a reply forward; DELIVERED arriving after READ changes nothing. */
const PRIOR_STATUSES: Readonly<Record<NormalizedStatusEvent["status"], ReplyStatus[]>> = {
  SENT: ["QUEUED", "SENDING", "UNKNOWN"],
  DELIVERED: ["QUEUED", "SENDING", "UNKNOWN", "SENT"],
  READ: ["QUEUED", "SENDING", "UNKNOWN", "SENT", "DELIVERED"],
  FAILED: ["QUEUED", "SENDING", "UNKNOWN", "SENT"],
};

function toTarget({ sender, ...row }: Prisma.ConversationGetPayload<{ select: typeof targetSelect }>): ReplyTarget {
  return { ...row, providerPhoneNumberId: sender.providerPhoneNumberId, isSenderActive: sender.isActive };
}

/** The catalog's parameter format is added after the request was checked, so it does not count. */
function isSameMessage(stored: Prisma.JsonValue, message: ReplyMessage): boolean {
  const comparable = (value: unknown): unknown => ({ ...JSON.parse(JSON.stringify(value)), parameterFormat: undefined });
  return isDeepStrictEqual(comparable(stored), comparable(message));
}

/** An agent's first reply to an unassigned conversation makes it theirs. The caller has locked the author. */
async function takeIfUnassigned(transaction: Prisma.TransactionClient, { organizationId, conversationId, authorId }: { organizationId: string; conversationId: string; authorId: string }): Promise<void> {
  const { count } = await transaction.conversation.updateMany({ where: { id: conversationId, assigneeId: null }, data: { assigneeId: authorId } });
  if (count === 1) await auditAssignment(transaction, organizationId, { conversationId, from: null, to: authorId, actorId: authorId });
}

export class PrismaConversationReplyRepository implements ReplyStore, ReplyDeliveryStore {
  constructor(private readonly database: DatabaseClient) {}

  async findTarget(organizationId: string, conversationId: string): Promise<ReplyTarget | null> {
    const row = await this.database.conversation.findFirst({ where: { id: conversationId, organizationId }, select: targetSelect });
    return row && toTarget(row);
  }

  async findRepeated({ conversationId, organizationId, key, message }: Parameters<ReplyStore["findRepeated"]>[0]): ReturnType<ReplyStore["findRepeated"]> {
    const row = await this.database.conversationReply.findUnique({ where: { organizationId_key: { organizationId, key } } });
    if (!row) return null;
    if (row.conversationId !== conversationId || !isSameMessage(row.message, message)) return { kind: "conflict" };
    const [reply] = await this.withAuthors([row]);
    return { kind: "existing", reply: reply! };
  }

  async create(input: NewReply): ReturnType<ReplyStore["create"]> {
    const { conversationId, organizationId, key, authorId, message, text } = input;
    const now = new Date();
    const { row, isNew } = await this.database.$transaction(async (transaction) => {
      const { count } = await transaction.conversationReply.createMany({
        data: [{ conversationId, organizationId, key, authorId, message: message as Prisma.InputJsonObject, text, status: "QUEUED", createdAt: now }],
        skipDuplicates: true,
      });
      const stored = await transaction.conversationReply.findUniqueOrThrow({ where: { organizationId_key: { organizationId, key } } });
      if (count === 1) {
        // The member before the conversation, in the same order as deactivation, so neither waits for the other forever.
        const isAuthorMember = await lockActiveMember(transaction, organizationId, authorId) !== null;
        await transaction.conversation.updateMany({ where: { id: conversationId, lastMessageAt: { lt: now } }, data: { lastMessageAt: now } });
        await transaction.conversation.updateMany({ where: { id: conversationId, waitingSince: { not: null } }, data: { waitingSince: null } });
        if (isAuthorMember) await takeIfUnassigned(transaction, { organizationId, conversationId, authorId });
        await transaction.auditLog.create({ data: { organizationId, type: "conversation.reply.queued", payload: { conversationId, replyId: stored.id, actorId: authorId, kind: message.kind } } });
      }
      return { row: stored, isNew: count === 1 };
    });
    if (!isNew && (row.conversationId !== conversationId || !isSameMessage(row.message, message))) return { kind: "conflict" };
    const [reply] = await this.withAuthors([row]);
    return { kind: isNew ? "created" : "existing", reply: reply! };
  }

  /** Newest first. */
  async list(conversationId: string, { before, limit }: ThreadQuery): Promise<readonly ConversationReply[]> {
    const rows = await this.database.conversationReply.findMany({
      where: {
        conversationId,
        ...(before ? { OR: [{ createdAt: { lt: before.occurredAt } }, { createdAt: before.occurredAt, id: { lt: before.id } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
    });
    return this.withAuthors(rows);
  }

  private async withAuthors(rows: readonly ReplyRow[]): Promise<readonly ConversationReply[]> {
    const ids = [...new Set(rows.map(({ authorId }) => authorId))];
    // Not a relation: the development session writes replies without being a member.
    const members = ids.length === 0 ? [] : await this.database.teamMember.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
    const names = new Map(members.map(({ id, name, email }) => [id, name ?? email]));
    return rows.map((row) => {
      // Written only by create.
      const message = row.message as ReplyMessage;
      return {
        id: row.id,
        kind: message.kind === "text" ? "TEXT" : "TEMPLATE",
        text: row.text,
        templateName: message.kind === "template" ? message.templateId : null,
        status: row.status,
        failureCode: row.status === "FAILED" ? row.failureCode : null,
        author: { id: row.authorId, name: names.get(row.authorId) ?? null },
        occurredAt: row.createdAt,
      };
    });
  }

  async load(replyId: string): Promise<{ message: ReplyMessage; target: ReplyTarget; createdAt: Date } | null> {
    const row = await this.database.conversationReply.findUnique({ where: { id: replyId }, select: { message: true, createdAt: true, conversation: { select: targetSelect } } });
    return row && { message: row.message as ReplyMessage, target: toTarget(row.conversation), createdAt: row.createdAt };
  }

  async claim(replyId: string): Promise<boolean> {
    return this.move(replyId, ["QUEUED"], { status: "SENDING" });
  }

  async release(replyId: string): Promise<void> {
    await this.move(replyId, ["SENDING"], { status: "QUEUED" });
  }

  async markSent(replyId: string, providerMessageId: string): Promise<void> {
    await this.database.conversationReply.updateMany({ where: { id: replyId }, data: { providerMessageId } });
    // A webhook can be faster and may already say DELIVERED.
    await this.move(replyId, ["SENDING", "UNKNOWN"], { status: "SENT" });
  }

  async markUnknown(replyId: string): Promise<void> {
    await this.move(replyId, ["SENDING"], { status: "UNKNOWN" });
  }

  async markFailed(replyId: string, failureCode: string): Promise<void> {
    await this.move(replyId, ["SENDING", "UNKNOWN"], { status: "FAILED", failureCode });
  }

  async listWaiting(before: Date, limit: number): Promise<readonly string[]> {
    const rows = await this.database.conversationReply.findMany({ where: { status: "QUEUED", updatedAt: { lt: before } }, orderBy: { createdAt: "asc" }, take: limit, select: { id: true } });
    return rows.map(({ id }) => id);
  }

  async markInterrupted(before: Date): Promise<number> {
    const { count } = await this.database.conversationReply.updateMany({ where: { status: "SENDING", updatedAt: { lt: before } }, data: { status: "UNKNOWN" } });
    return count;
  }

  /** Applies a delivery status from a webhook. Returns false when the message is not a reply. */
  async recordStatus(event: NormalizedStatusEvent, replyId: string | undefined): Promise<boolean> {
    const reply = await this.database.conversationReply.findUnique({
      where: replyId ? { id: replyId } : { providerMessageId: event.providerMessageId },
      select: { id: true },
    });
    if (!reply) return false;
    await this.database.conversationReply.updateMany({
      where: { id: reply.id, status: { in: PRIOR_STATUSES[event.status] } },
      data: {
        status: event.status,
        providerMessageId: event.providerMessageId,
        ...(event.status === "FAILED" ? { failureCode: event.errorCode === undefined ? "REJECTED" : String(event.errorCode) } : {}),
      },
    });
    return true;
  }

  private async move(replyId: string, from: ReplyStatus[], data: Prisma.ConversationReplyUpdateManyMutationInput): Promise<boolean> {
    const { count } = await this.database.conversationReply.updateMany({ where: { id: replyId, status: { in: from } }, data });
    return count === 1;
  }
}
