import type { OpenSessionInput, OpenSessionResult, SignInAttempt, SignInStore } from "../../modules/team/domain/sign-in.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaSignInStore implements SignInStore {
  constructor(private readonly database: DatabaseClient) {}

  async saveAttempt(attempt: SignInAttempt, now: Date): Promise<void> {
    await this.database.signInAttempt.deleteMany({ where: { expiresAt: { lte: now } } });
    await this.database.signInAttempt.create({ data: attempt });
  }

  async takeAttempt(stateHash: string, now: Date): Promise<Pick<SignInAttempt, "nonce" | "codeVerifier"> | null> {
    const attempt = await this.database.signInAttempt.findUnique({ where: { stateHash } });
    if (!attempt) return null;
    // Only the request that deletes the row may use it.
    const { count } = await this.database.signInAttempt.deleteMany({ where: { stateHash } });
    if (count !== 1 || attempt.expiresAt <= now) return null;
    return { nonce: attempt.nonce, codeVerifier: attempt.codeVerifier };
  }

  async openSession({ identity, tokenHash, now, expiresAt, preferredSenderId }: OpenSessionInput): Promise<OpenSessionResult> {
    const { subject, name } = identity;
    return this.database.$transaction(async (transaction) => {
      const member = await transaction.teamMember.findUnique({ where: { googleSubject: subject } })
        ?? await transaction.teamMember.findFirst({ where: { email: identity.email.trim().toLowerCase(), googleSubject: null } });
      if (!member) return { kind: "refused", reason: "not_invited" };
      if (member.deactivatedAt) return { kind: "refused", reason: "deactivated" };

      const senders = await transaction.sender.findMany({
        where: { organizationId: member.organizationId, isActive: true },
        orderBy: { createdAt: "asc" },
        select: { id: true, wabaId: true },
      });
      const sender = senders.find(({ id }) => id === preferredSenderId) ?? senders[0];
      if (!sender) return { kind: "refused", reason: "no_sender" };

      // Checked again while taking the row lock: the member may be changed or deactivated at this moment.
      const { count } = await transaction.teamMember.updateMany({
        where: { id: member.id, deactivatedAt: null, OR: [{ googleSubject: subject }, { googleSubject: null }] },
        data: { googleSubject: subject, lastSignInAt: now, ...(name ? { name } : {}) },
      });
      if (count === 0) return { kind: "refused", reason: "deactivated" };

      const { role } = await transaction.teamMember.findUniqueOrThrow({ where: { id: member.id }, select: { role: true } });
      const { organizationId } = member;
      await transaction.adminSession.create({
        data: { tokenHash, userId: member.id, organizationId, wabaId: sender.wabaId, senderId: sender.id, roles: [role], expiresAt },
      });
      await transaction.auditLog.create({ data: { organizationId, type: "team.member.signed-in", payload: { memberId: member.id } } });
      return { kind: "opened" };
    });
  }

  async closeSession(tokenHash: string, now: Date): Promise<void> {
    await this.database.$transaction(async (transaction) => {
      const session = await transaction.adminSession.findUnique({ where: { tokenHash }, select: { userId: true, organizationId: true } });
      const { count } = await transaction.adminSession.updateMany({ where: { tokenHash, revokedAt: null }, data: { revokedAt: now } });
      if (!session || count === 0) return;
      await transaction.auditLog.create({
        data: { organizationId: session.organizationId, type: "team.member.signed-out", payload: { memberId: session.userId } },
      });
    });
  }
}
