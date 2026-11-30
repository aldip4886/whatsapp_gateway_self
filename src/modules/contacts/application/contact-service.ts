import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { validateContactInput, type Contact, type ContactInput, type ContactRepository } from "../domain/contact.js";

export class ContactService {
  constructor(private readonly repository: ContactRepository) {}

  async create(context: AuthorizationContext, input: Omit<ContactInput, "organizationId">): Promise<Contact> {
    requirePermission(context, "contact:write");
    const validated = validateContactInput({ ...input, organizationId: context.organizationId });
    const existing = await this.repository.findByPhone(context.organizationId, validated.phoneE164);
    if (existing) return existing;
    return this.repository.create(validated);
  }
}
