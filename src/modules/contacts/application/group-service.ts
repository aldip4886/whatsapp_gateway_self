import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type { ContactGroup, GroupRepository } from "../domain/group.js";

export class GroupService {
  constructor(private readonly repository: GroupRepository, private readonly audit?: AuditWriter) {}

  async list(context: AuthorizationContext): Promise<readonly ContactGroup[]> {
    requirePermission(context, "contact:read");
    return this.repository.list(context.organizationId);
  }

  async addMember(context: AuthorizationContext, contactId: string, rawName: string): Promise<ContactGroup> {
    requirePermission(context, "contact:write");
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name || name.length > 80) throw new Error("Group name must contain between 1 and 80 characters.");
    const group = await this.repository.addMember({
      organizationId: context.organizationId,
      contactId,
      name,
      key: name.toLocaleLowerCase("id-ID"),
    });
    await this.audit?.record({ organizationId: context.organizationId, type: "contact.group.member_added", payload: { contactId, groupId: group.id, key: group.key } });
    return group;
  }
}
