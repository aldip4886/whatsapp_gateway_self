export type ContactTag = {
  id: string;
  organizationId: string;
  name: string;
  key: string;
};

export type TagAssignmentInput = {
  organizationId: string;
  contactId: string;
  name: string;
  key: string;
};

export interface TagRepository {
  list(organizationId: string): Promise<readonly ContactTag[]>;
  assign(input: TagAssignmentInput): Promise<ContactTag>;
}
