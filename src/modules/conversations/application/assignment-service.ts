import { can, requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { MEMBER_ROLES, type MemberRole } from "../../team/domain/member.js";
import { isConversationStatus, type Assignee, type AssignmentStore } from "../domain/assignment.js";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Roles whose members can answer conversations, and so can own them. */
const ELIGIBLE_ROLES: readonly MemberRole[] = MEMBER_ROLES.filter((role) => can({ userId: "", organizationId: "", roles: [role] }, "conversation:write"));

/** Someone else changed the owner first. Carries the owner now, so the caller can show it. */
export class AssignmentChangedError extends Error {
  readonly code = "ASSIGNMENT_CHANGED";

  constructor(readonly assignee: Assignee | null) {
    super("The conversation's owner changed in the meantime.");
    this.name = "AssignmentChangedError";
  }
}

/** Who handles a conversation, and whether it is resolved. */
export class AssignmentService {
  constructor(private readonly store: AssignmentStore) {}

  /** Taking, assigning, reassigning and unassigning: `expectedAssigneeId` is the owner the caller saw. */
  async assign(context: AuthorizationContext, conversationId: string, input: { assigneeId: string | null; expectedAssigneeId: string | null }): Promise<{ assignee: Assignee | null }> {
    requirePermission(context, "conversation:assign");
    if (!UUID.test(conversationId)) throw new Error("Conversation was not found.");
    const assigneeId = checkedMember(input.assigneeId, "assigneeId");
    const expectedAssigneeId = checkedMember(input.expectedAssigneeId, "expectedAssigneeId");
    const result = await this.store.assign({
      organizationId: context.organizationId, conversationId, actorId: context.userId, assigneeId, expectedAssigneeId, eligibleRoles: ELIGIBLE_ROLES,
    });
    if (result.kind === "not_found") throw new Error("Conversation was not found.");
    if (result.kind === "invalid_assignee") throw new Error("Invalid assigneeId: choose an active team member who answers conversations.");
    if (result.kind === "stale") throw new AssignmentChangedError(result.assignee);
    return { assignee: result.assignee };
  }

  async setStatus(context: AuthorizationContext, conversationId: string, status: string): Promise<void> {
    requirePermission(context, "conversation:write");
    if (!isConversationStatus(status)) throw new Error("Invalid status: use OPEN or RESOLVED.");
    const isFound = UUID.test(conversationId)
      && await this.store.setStatus({ organizationId: context.organizationId, conversationId, actorId: context.userId, status });
    if (!isFound) throw new Error("Conversation was not found.");
  }

  async listAssignees(context: AuthorizationContext): Promise<readonly Assignee[]> {
    requirePermission(context, "conversation:assign");
    return this.store.listAssignees(context.organizationId, ELIGIBLE_ROLES);
  }
}

function checkedMember(value: string | null, field: string): string | null {
  if (value === null) return null;
  if (!UUID.test(value)) throw new Error(`Invalid ${field}: it must be a team member ID or null.`);
  return value.toLowerCase();
}
