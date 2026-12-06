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
  assign(input: TagAssignmentInput): Promise<ContactTag>;
}
