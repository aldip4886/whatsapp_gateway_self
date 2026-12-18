import type { Prisma } from "@prisma/client";
import type {
  ContactPanel,
  ConversationContextStore,
  ConversationLabel,
  ConversationNote,
  LabelChange,
  LabelResult,
} from "../../modules/conversations/domain/context.js";
import { withAuthors } from "./conversation-repository.js";
import type { DatabaseClient } from "./prisma-client.js";

type Transaction = Prisma.TransactionClient;
type Scope = { organizationId: string; conversationId: string };

const byName = { tag: { name: "asc" } } satisfies Prisma.ContactTagOrderByWithRelationInput;

async function labelsOf(database: Pick<DatabaseClient, "contactTag">, contactId: string): Promise<readonly ConversationLabel[]> {
  const rows = await database.contactTag.findMany({ where: { contactId }, orderBy: byName, select: { tag: { select: { id: true, name: true } } } });
  return rows.map(({ tag }) => tag);
}

/** Locks the conversation, so label changes of one conversation run one after another. */
async function lockedConversation(transaction: Transaction, { organizationId, conversationId }: Scope): Promise<{ contactId: string | null } | null> {
  const [row] = await transaction.$queryRaw<Array<{ contactId: string | null }>>`
    SELECT "contactId" FROM "Conversation" WHERE "id" = ${conversationId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  return row ?? null;
}

async function audit(transaction: Transaction, organizationId: string, type: string, payload: Record<string, string>): Promise<void> {
  await transaction.auditLog.create({ data: { organizationId, type, payload } });
}

export class PrismaConversationContextRepository implements ConversationContextStore {
  constructor(private readonly database: DatabaseClient) {}

  async panel(organizationId: string, conversationId: string, campaignLimit: number): Promise<ContactPanel | null> {
    const conversation = await this.database.conversation.findFirst({
      where: { id: conversationId, organizationId },
      select: { id: true, senderId: true, profileName: true, contact: { select: { id: true, name: true, phoneE164: true } } },
    });
    if (!conversation) return null;
    const { contact } = conversation;
    if (!contact) return { conversationId, contact: null, profileName: conversation.profileName, labels: [], consent: null, campaigns: [] };
    const [labels, consent, campaigns] = await Promise.all([
      labelsOf(this.database, contact.id),
      // The same rule as dispatch: the latest record for this sender decides.
      this.database.consent.findFirst({
        where: { organizationId, senderId: conversation.senderId, contactId: contact.id },
        orderBy: [{ recordedAt: "desc" }, { id: "desc" }],
        select: { status: true, source: true, recordedAt: true },
      }),
      this.campaigns(organizationId, contact.id, campaignLimit),
    ]);
    return { conversationId, contact, profileName: conversation.profileName, labels, consent, campaigns };
  }

  /** The newest campaigns that included the contact, with what happened to their message. */
  private async campaigns(organizationId: string, contactId: string, limit: number): Promise<ContactPanel["campaigns"]> {
    const recipients = await this.database.campaignRecipient.findMany({
      where: { recipientId: contactId, campaign: { organizationId } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select: { id: true, createdAt: true, campaign: { select: { id: true, name: true } } },
    });
    if (recipients.length === 0) return [];
    const outcomes = await this.database.messageSendOutcome.findMany({
      where: { organizationId, recipientSnapshotId: { in: recipients.map(({ id }) => id) } },
      select: { recipientSnapshotId: true, status: true, createdAt: true },
    });
    const outcomeOf = new Map(outcomes.map((outcome) => [outcome.recipientSnapshotId, outcome]));
    return recipients
      .map(({ id, createdAt, campaign }) => {
        const outcome = outcomeOf.get(id);
        return { campaign, status: outcome?.status ?? null, at: outcome?.createdAt ?? createdAt };
      })
      .sort((left, right) => right.at.getTime() - left.at.getTime());
  }

  async listLabels(organizationId: string): Promise<readonly ConversationLabel[]> {
    return this.database.tag.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  }

  async addLabel({ organizationId, conversationId, actorId, name, key }: LabelChange & { name: string; key: string }): Promise<LabelResult> {
    return this.database.$transaction(async (transaction) => {
      const conversation = await lockedConversation(transaction, { organizationId, conversationId });
      if (!conversation) return { kind: "not_found" };
      const { contactId } = conversation;
      if (!contactId) return { kind: "no_contact" };
      const tag = await transaction.tag.upsert({
        where: { organizationId_key: { organizationId, key } },
        create: { organizationId, name, key },
        // An existing tag keeps its name: other contacts and segments share it.
        update: {},
        select: { id: true },
      });
      const { count } = await transaction.contactTag.createMany({ data: [{ contactId, tagId: tag.id }], skipDuplicates: true });
      if (count > 0) await audit(transaction, organizationId, "conversation.label.added", { conversationId, contactId, tagId: tag.id, actorId });
      return { kind: "changed", labels: await labelsOf(transaction, contactId) };
    });
  }

  async removeLabel({ organizationId, conversationId, actorId, tagId }: LabelChange & { tagId: string }): Promise<LabelResult> {
    return this.database.$transaction(async (transaction) => {
      const conversation = await lockedConversation(transaction, { organizationId, conversationId });
      if (!conversation) return { kind: "not_found" };
      const { contactId } = conversation;
      if (!contactId) return { kind: "no_contact" };
      // The tag stays: other contacts and saved segments may use it.
      const { count } = await transaction.contactTag.deleteMany({ where: { contactId, tagId, tag: { organizationId } } });
      if (count > 0) await audit(transaction, organizationId, "conversation.label.removed", { conversationId, contactId, tagId, actorId });
      return { kind: "changed", labels: await labelsOf(transaction, contactId) };
    });
  }

  /** The text is not audited: notes are personal data and expire with messages. */
  async addNote({ organizationId, conversationId, authorId, text }: Scope & { authorId: string; text: string }): Promise<ConversationNote | null> {
    const row = await this.database.$transaction(async (transaction) => {
      const conversation = await transaction.conversation.findFirst({ where: { id: conversationId, organizationId }, select: { id: true } });
      if (!conversation) return null;
      const note = await transaction.conversationNote.create({
        data: { conversationId, organizationId, authorId, text },
        select: { id: true, text: true, authorId: true, createdAt: true },
      });
      await audit(transaction, organizationId, "conversation.note.added", { conversationId, noteId: note.id, actorId: authorId });
      return note;
    });
    if (!row) return null;
    const [note] = await withAuthors(this.database, [row]);
    return note ?? null;
  }
}
