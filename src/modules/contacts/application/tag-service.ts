import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { ContactTag, TagRepository } from "../domain/tag.js";

export class TagService {
  constructor(private readonly repository: TagRepository) {}

  async assign(context: AuthorizationContext, contactId: string, rawName: string): Promise<ContactTag> {
    requirePermission(context, "contact:write");
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name || name.length > 60) throw new Error("Tag name must contain between 1 and 60 characters.");
    const key = name.toLocaleLowerCase("id-ID");
    return this.repository.assign({ organizationId: context.organizationId, contactId, name, key });
  }
}
