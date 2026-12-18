import type { Prisma } from "@prisma/client";
import type { Assignee, AssignmentRequest, AssignmentResult, AssignmentStore, ConversationStatus } from "../../modules/conversations/domain/assignment.js";
import type { MemberRole } from "../../modules/team/domain/member.js";
import type { DatabaseClient } from "./prisma-client.js";

type Transaction = Prisma.TransactionClient;
type MemberRow = { id: string; name: string | null; email: string };

const toAssignee = ({ id, name, email }: MemberRow): Assignee => ({ id, name: name ?? email });

/**
 * Locks an active member against deactivation until the transaction ends. Lock members before
 * conversations: deactivation does the same, so the two cannot wait for each other.
 */
export async function lockActiveMember(transaction: Transaction, organizationId: string, memberId: string, roles?: readonly MemberRole[]): Promise<Assignee | null> {
  const [row] = await transaction.$queryRaw<MemberRow[]>`
    SELECT "id", "name", "email" FROM "TeamMember"
    WHERE "id"::text = ${memberId} AND "organizationId" = ${organizationId}::uuid AND "deactivatedAt" IS NULL
      AND (${roles === undefined} OR "role"::text = ANY(${[...(roles ?? [])]}::text[]))
    FOR SHARE`;
  return row ? toAssignee(row) : null;
}

/** `actorId` is null for changes the gateway makes by itself. */
export async function auditAssignment(transaction: Transaction, organizationId: string, change: { conversationId: string; from: string | null; to: string | null; actorId: string | null }): Promise<void> {
  await transaction.auditLog.create({ data: { organizationId, type: "conversation.assignment.changed", payload: change } });
}

async function findAssignee(transaction: Transaction, memberId: string | null): Promise<Assignee | null> {
  if (memberId === null) return null;
  const row = await transaction.teamMember.findUnique({ where: { id: memberId }, select: { id: true, name: true, email: true } });
  return row && toAssignee(row);
}

export class PrismaConversationAssignmentRepository implements AssignmentStore {
  constructor(private readonly database: DatabaseClient) {}

  async assign({ organizationId, conversationId, actorId, assigneeId, expectedAssigneeId, eligibleRoles }: AssignmentRequest): Promise<AssignmentResult> {
    return this.database.$transaction(async (transaction) => {
      const assignee = assigneeId === null ? null : await lockActiveMember(transaction, organizationId, assigneeId, eligibleRoles);
      if (assigneeId !== null && !assignee) return { kind: "invalid_assignee" as const };
      // Waits for a concurrent change, then sees its owner.
      const [conversation] = await transaction.$queryRaw<Array<{ assigneeId: string | null }>>`
        SELECT "assigneeId" FROM "Conversation" WHERE "id" = ${conversationId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
      if (!conversation) return { kind: "not_found" as const };
      if (conversation.assigneeId !== expectedAssigneeId) return { kind: "stale" as const, assignee: await findAssignee(transaction, conversation.assigneeId) };
      if (conversation.assigneeId !== assigneeId) {
        await transaction.conversation.update({ where: { id: conversationId }, data: { assigneeId } });
        await auditAssignment(transaction, organizationId, { conversationId, from: conversation.assigneeId, to: assigneeId, actorId });
      }
      return { kind: "assigned" as const, assignee };
    });
  }

  async setStatus({ organizationId, conversationId, actorId, status }: { organizationId: string; conversationId: string; actorId: string; status: ConversationStatus }): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const isResolving = status === "RESOLVED";
      const { count } = await transaction.conversation.updateMany({
        where: { id: conversationId, organizationId, resolvedAt: isResolving ? null : { not: null } },
        data: { resolvedAt: isResolving ? new Date() : null },
      });
      if (count === 1) {
        await transaction.auditLog.create({ data: { organizationId, type: "conversation.status.changed", payload: { conversationId, status, actorId } } });
        return true;
      }
      // Already in that state, or not there at all.
      return await transaction.conversation.count({ where: { id: conversationId, organizationId } }) === 1;
    });
  }

  async listAssignees(organizationId: string, eligibleRoles: readonly MemberRole[]): Promise<readonly Assignee[]> {
    const rows = await this.database.teamMember.findMany({
      where: { organizationId, deactivatedAt: null, role: { in: [...eligibleRoles] } },
      orderBy: [{ name: { sort: "asc", nulls: "last" } }, { email: "asc" }],
      select: { id: true, name: true, email: true },
    });
    return rows.map(toAssignee);
  }
}
