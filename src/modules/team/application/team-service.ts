import { permissionsOf, requirePermission, type AuthorizationContext, type Permission, type PlatformRole } from "../../../platform/auth/rbac.js";
import { MEMBER_ROLES, isMemberRole, normalizeEmail, type Member, type MemberChange, type MemberRole, type TeamRepository } from "../domain/member.js";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export type SessionDescription = {
  /** Null for the development session and API keys, which belong to no member. */
  member: { id: string; email: string; name: string | null } | null;
  roles: readonly PlatformRole[];
  permissions: readonly Permission[];
};

/** Team administration. The repository audits every change in the same transaction. */
export class TeamService {
  constructor(private readonly repository: TeamRepository) {}

  async list(context: AuthorizationContext): Promise<readonly Member[]> {
    requirePermission(context, "admin:write");
    return this.repository.list(context.organizationId);
  }

  async invite(context: AuthorizationContext, input: { email: string; role: string }): Promise<Member> {
    requirePermission(context, "admin:write");
    const result = await this.repository.invite({
      organizationId: context.organizationId,
      email: normalizeEmail(input.email),
      role: checkedRole(input.role),
      actorId: context.userId,
    });
    if (result.kind === "exists") throw new Error("This email address already belongs to a team member.");
    return result.member;
  }

  async changeRole(context: AuthorizationContext, memberId: string, role: string): Promise<Member> {
    requirePermission(context, "admin:write");
    const checked = checkedRole(role);
    return changedMember(await this.repository.changeRole({ ...target(context, memberId), role: checked }));
  }

  async deactivate(context: AuthorizationContext, memberId: string): Promise<Member> {
    requirePermission(context, "admin:write");
    return changedMember(await this.repository.deactivate(target(context, memberId)));
  }

  /** Who is signed in and what they may do, for any role. */
  async describe(context: AuthorizationContext): Promise<SessionDescription> {
    const member = UUID.test(context.userId) ? await this.repository.find(context.organizationId, context.userId) : null;
    return {
      member: member && { id: member.id, email: member.email, name: member.name },
      roles: context.roles,
      permissions: permissionsOf(context),
    };
  }
}

function checkedRole(role: string): MemberRole {
  if (!isMemberRole(role)) throw new Error(`Invalid role: use one of ${MEMBER_ROLES.join(", ")}.`);
  return role;
}

function target(context: AuthorizationContext, memberId: string): { organizationId: string; memberId: string; actorId: string } {
  if (!UUID.test(memberId)) throw new Error("Team member was not found.");
  return { organizationId: context.organizationId, memberId, actorId: context.userId };
}

function changedMember(result: MemberChange): Member {
  if (result.kind === "not_found") throw new Error("Team member was not found.");
  if (result.kind === "last_admin") throw new Error("The last active administrator cannot be demoted or deactivated.");
  return result.member;
}
