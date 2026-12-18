import type { Prisma } from "@prisma/client";
import type { Member, MemberChange, MemberRole, TeamRepository } from "../../modules/team/domain/member.js";
import { can } from "../../platform/auth/rbac.js";
import type { DatabaseClient } from "./prisma-client.js";

type Transaction = Prisma.TransactionClient;
type MemberRow = Prisma.TeamMemberGetPayload<object>;

/** Members who have signed in and may manage the team. */
const activeAdmin = { role: "ADMIN", deactivatedAt: null, googleSubject: { not: null } } satisfies Prisma.TeamMemberWhereInput;

function toMember(row: MemberRow): Member {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.deactivatedAt ? "DEACTIVATED" : row.googleSubject ? "ACTIVE" : "INVITED",
    invitedAt: row.invitedAt,
    lastSignInAt: row.lastSignInAt,
  };
}

/** Team changes run one at a time per organization, so two administrators cannot remove each other at once. */
async function lockTeam(transaction: Transaction, organizationId: string): Promise<void> {
  await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`team:${organizationId}`}, 0))`;
}

export class PrismaTeamRepository implements TeamRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string): Promise<readonly Member[]> {
    const rows = await this.database.teamMember.findMany({ where: { organizationId }, orderBy: [{ deactivatedAt: { sort: "asc", nulls: "first" } }, { email: "asc" }] });
    return rows.map(toMember);
  }

  async find(organizationId: string, memberId: string): Promise<Member | null> {
    const row = await this.database.teamMember.findFirst({ where: { id: memberId, organizationId } });
    return row && toMember(row);
  }

  async invite({ organizationId, email, role, actorId }: Parameters<TeamRepository["invite"]>[0]): ReturnType<TeamRepository["invite"]> {
    return this.database.$transaction(async (transaction) => {
      await lockTeam(transaction, organizationId);
      const existing = await transaction.teamMember.findUnique({ where: { email } });
      if (existing && (existing.organizationId !== organizationId || !existing.deactivatedAt)) return { kind: "exists" as const };
      const row = existing
        // The address may have a new owner by now, so the next sign-in links the account afresh.
        ? await transaction.teamMember.update({ where: { id: existing.id }, data: { role, deactivatedAt: null, googleSubject: null, invitedAt: new Date() } })
        : await transaction.teamMember.create({ data: { organizationId, email, role } });
      await audit(transaction, organizationId, "invited", { memberId: row.id, role, actorId });
      return { kind: "invited" as const, member: toMember(row) };
    });
  }

  async changeRole({ role, ...target }: Parameters<TeamRepository["changeRole"]>[0]): Promise<MemberChange> {
    return this.change(target, { staysAdmin: role === "ADMIN", isRoleChange: true }, async (transaction, member) => {
      if (member.role === role) return member;
      const row = await transaction.teamMember.update({ where: { id: member.id }, data: { role } });
      await transaction.adminSession.updateMany({ where: { userId: member.id, revokedAt: null }, data: { roles: [role] satisfies MemberRole[] } });
      await audit(transaction, target.organizationId, "role-changed", { memberId: member.id, from: member.role, to: role, actorId: target.actorId });
      // A role that cannot answer conversations cannot own them either.
      if (!can({ userId: member.id, organizationId: target.organizationId, roles: [role] }, "conversation:write")) {
        await releaseOpenConversations(transaction, target.organizationId, member.id, target.actorId);
      }
      return row;
    });
  }

  async deactivate(target: Parameters<TeamRepository["deactivate"]>[0]): Promise<MemberChange> {
    return this.change(target, { staysAdmin: false, isRoleChange: false }, async (transaction, member) => {
      if (member.deactivatedAt) return member;
      const now = new Date();
      // The member first: a sign-in in progress holds this row until its session is visible to the next statement.
      const row = await transaction.teamMember.update({ where: { id: member.id }, data: { deactivatedAt: now } });
      const revoked = await transaction.adminSession.updateMany({ where: { userId: member.id, revokedAt: null }, data: { revokedAt: now } });
      await audit(transaction, target.organizationId, "deactivated", { memberId: member.id, revokedSessions: revoked.count, actorId: target.actorId });
      await releaseOpenConversations(transaction, target.organizationId, member.id, target.actorId);
      return row;
    });
  }

  private async change(
    { organizationId, memberId }: { organizationId: string; memberId: string },
    { staysAdmin, isRoleChange }: { staysAdmin: boolean; isRoleChange: boolean },
    apply: (transaction: Transaction, member: MemberRow) => Promise<MemberRow>,
  ): Promise<MemberChange> {
    return this.database.$transaction(async (transaction) => {
      await lockTeam(transaction, organizationId);
      const member = await transaction.teamMember.findFirst({ where: { id: memberId, organizationId } });
      // Deactivated members come back through a new invitation, which sets the role.
      if (!member || (isRoleChange && member.deactivatedAt)) return { kind: "not_found" as const };
      const isActiveAdmin = member.role === "ADMIN" && !member.deactivatedAt && member.googleSubject !== null;
      if (isActiveAdmin && !staysAdmin && await transaction.teamMember.count({ where: { organizationId, id: { not: memberId }, ...activeAdmin } }) === 0) {
        return { kind: "last_admin" as const };
      }
      return { kind: "changed" as const, member: toMember(await apply(transaction, member)) };
    });
  }
}

/** Open conversations go back to the team; resolved ones keep who handled them. */
async function releaseOpenConversations(transaction: Transaction, organizationId: string, memberId: string, actorId: string): Promise<void> {
  // One statement, so a conversation reopened meanwhile is rechecked and released too.
  const conversations = await transaction.$queryRaw<Array<{ id: string }>>`
    UPDATE "Conversation" SET "assigneeId" = NULL, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "organizationId" = ${organizationId}::uuid AND "assigneeId" = ${memberId}::uuid AND "resolvedAt" IS NULL
    RETURNING "id"`;
  if (conversations.length === 0) return;
  await transaction.auditLog.createMany({
    data: conversations.map(({ id }) => ({ organizationId, type: "conversation.assignment.changed", payload: { conversationId: id, from: memberId, to: null, actorId } })),
  });
}

async function audit(transaction: Transaction, organizationId: string, action: string, payload: Prisma.InputJsonObject): Promise<void> {
  await transaction.auditLog.create({ data: { organizationId, type: `team.member.${action}`, payload } });
}
