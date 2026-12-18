import type { MemberRole } from "../../team/domain/member.js";

/** Open views leave out resolved conversations; `all` shows every conversation. */
export const CONVERSATION_VIEWS = ["all", "unassigned", "mine", "waiting", "resolved"] as const;
export type ConversationView = (typeof CONVERSATION_VIEWS)[number];

export const CONVERSATION_STATUSES = ["OPEN", "RESOLVED"] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export type Assignee = { id: string; name: string | null };

/**
 * `stale`: the conversation's owner is no longer the one the caller saw; nothing changed.
 * `invalid_assignee`: not an active member of the organization who may answer conversations.
 */
export type AssignmentResult =
  | { kind: "assigned"; assignee: Assignee | null }
  | { kind: "stale"; assignee: Assignee | null }
  | { kind: "not_found" }
  | { kind: "invalid_assignee" };

export type AssignmentRequest = {
  organizationId: string;
  conversationId: string;
  actorId: string;
  /** Null unassigns. */
  assigneeId: string | null;
  /** The owner the caller saw; the change applies only while it is still the owner. */
  expectedAssigneeId: string | null;
  eligibleRoles: readonly MemberRole[];
};

/** Every change is audited in the same transaction. */
export interface AssignmentStore {
  assign(request: AssignmentRequest): Promise<AssignmentResult>;
  /** False when the conversation does not exist in the organization. */
  setStatus(input: { organizationId: string; conversationId: string; actorId: string; status: ConversationStatus }): Promise<boolean>;
  /** Active members with one of the roles, by name. */
  listAssignees(organizationId: string, eligibleRoles: readonly MemberRole[]): Promise<readonly Assignee[]>;
}

export function isConversationView(value: string): value is ConversationView {
  return (CONVERSATION_VIEWS as readonly string[]).includes(value);
}

export function isConversationStatus(value: string): value is ConversationStatus {
  return (CONVERSATION_STATUSES as readonly string[]).includes(value);
}
