import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { validateContactInput, type Contact, type ContactInput, type ContactListResult, type ContactRepository } from "../domain/contact.js";
import type { AuditWriter } from "../../../platform/audit.js";

export class ContactService {
  constructor(private readonly repository: ContactRepository, private readonly audit?: AuditWriter) {}

  async create(context: AuthorizationContext, input: Omit<ContactInput, "organizationId">): Promise<Contact> {
    requirePermission(context, "contact:write");
    const validated = validateContactInput({ ...input, organizationId: context.organizationId });
    const existing = await this.repository.findByPhone(context.organizationId, validated.phoneE164);
    if (existing) return existing;
    const contact = await this.repository.create(validated);
    await this.audit?.record({ organizationId: context.organizationId, type: "contact.created", payload: { contactId: contact.id } });
    return contact;
  }

  async list(context: AuthorizationContext, query: { query?: string; page?: number; limit?: number }): Promise<ContactListResult & { page: number; limit: number }> {
    requirePermission(context, "contact:read");
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    if (!Number.isInteger(page) || page < 1) throw new Error("page must be a positive integer.");
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("limit must be an integer between 1 and 100.");
    const result = await this.repository.list({ organizationId: context.organizationId, ...(query.query === undefined ? {} : { query: query.query }), page, limit });
    return { ...result, page, limit };
  }

  async remove(context: AuthorizationContext, contactId: string): Promise<void> {
    requirePermission(context, "contact:write");
    await this.repository.remove(context.organizationId, contactId);
    await this.audit?.record({ organizationId: context.organizationId, type: "contact.deleted", payload: { contactId } });
  }
}
