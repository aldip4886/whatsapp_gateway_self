/** Roles an administrator can give to a person. SUPER_ADMIN and API_USER are for operators and API keys. */
export const MEMBER_ROLES = ["ADMIN", "CAMPAIGN_MANAGER", "ANALYST", "AGENT"] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

/** INVITED until the first sign-in links a Google account. */
export type MemberStatus = "INVITED" | "ACTIVE" | "DEACTIVATED";

export type Member = {
  id: string;
  email: string;
  name: string | null;
  role: MemberRole;
  status: MemberStatus;
  invitedAt: Date;
  lastSignInAt: Date | null;
};

type Change = { organizationId: string; memberId: string; actorId: string };

/** `last_admin`: refused, because no administrator who has signed in would remain. */
export type MemberChange = { kind: "changed"; member: Member } | { kind: "not_found" } | { kind: "last_admin" };

export interface TeamRepository {
  list(organizationId: string): Promise<readonly Member[]>;
  find(organizationId: string, memberId: string): Promise<Member | null>;
  /** Adds a member, or invites a deactivated one again. */
  invite(input: { organizationId: string; email: string; role: MemberRole; actorId: string }): Promise<{ kind: "invited"; member: Member } | { kind: "exists" }>;
  /** Also applies to sessions that are already open. */
  changeRole(input: Change & { role: MemberRole }): Promise<MemberChange>;
  /** Also revokes every session of the member. */
  deactivate(input: Change): Promise<MemberChange>;
}

const MAX_EMAIL_LENGTH = 254;

export function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Invalid email address.");
  return email;
}

export function isMemberRole(value: string): value is MemberRole {
  return (MEMBER_ROLES as readonly string[]).includes(value);
}
