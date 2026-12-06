import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { ContactGroup, GroupRepository } from "../domain/group.js";

export class GroupService {
  constructor(private readonly repository: GroupRepository) {}

  async addMember(context: AuthorizationContext, contactId: string, rawName: string): Promise<ContactGroup> {
    requirePermission(context, "contact:write");
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name || name.length > 80) throw new Error("Group name must contain between 1 and 80 characters.");
    return this.repository.addMember({
      organizationId: context.organizationId,
      contactId,
      name,
      key: name.toLocaleLowerCase("id-ID"),
    });
  }
}
