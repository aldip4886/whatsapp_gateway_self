import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type { ContactTag, TagRepository } from "../domain/tag.js";

export class TagService {
  constructor(private readonly repository: TagRepository, private readonly audit?: AuditWriter) {}

  async list(context: AuthorizationContext): Promise<readonly ContactTag[]> {
    requirePermission(context, "contact:read");
    return this.repository.list(context.organizationId);
  }

  async assign(context: AuthorizationContext, contactId: string, rawName: string): Promise<ContactTag> {
    requirePermission(context, "contact:write");
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name || name.length > 60) throw new Error("Tag name must contain between 1 and 60 characters.");
    const key = name.toLocaleLowerCase("id-ID");
    const tag = await this.repository.assign({ organizationId: context.organizationId, contactId, name, key });
    await this.audit?.record({
      organizationId: context.organizationId,
      type: "contact.tag.assigned",
      payload: { contactId, tagId: tag.id, key: tag.key },
    });
    return tag;
  }
}
