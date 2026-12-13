export type ContactGroup = {
  id: string;
  organizationId: string;
  name: string;
  key: string;
};

export type GroupMemberInput = {
  organizationId: string;
  contactId: string;
  name: string;
  key: string;
};

export interface GroupRepository {
  list(organizationId: string): Promise<readonly ContactGroup[]>;
  addMember(input: GroupMemberInput): Promise<ContactGroup>;
}
