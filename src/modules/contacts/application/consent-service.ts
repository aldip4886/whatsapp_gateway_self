import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";

export type ConsentChange = {
  contactId: string;
  senderId: string;
  status: "OPTED_IN" | "OPTED_OUT";
  source: string;
  scope: string;
};

export interface ConsentRepository {
  record(input: ConsentChange & { organizationId: string }): Promise<{ id: string; recordedAt: Date }>;
}

export class ConsentService {
  constructor(private readonly repository: ConsentRepository, private readonly audit: AuditWriter) {}

  async record(context: AuthorizationContext, input: ConsentChange) {
    requirePermission(context, "contact:write");
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input.contactId)) throw new Error("Contact ID must be a UUID.");
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input.senderId)) throw new Error("Sender ID must be a UUID.");
    if (input.status !== "OPTED_IN" && input.status !== "OPTED_OUT") throw new Error("Consent status must be OPTED_IN or OPTED_OUT.");
    const source = input.source.trim();
    const scope = input.scope.trim();
    if (!source || source.length > 120) throw new Error("Consent source must be between 1 and 120 characters.");
    if (!scope || scope.length > 120) throw new Error("Consent scope must be between 1 and 120 characters.");

    const consent = await this.repository.record({ ...input, source, scope, organizationId: context.organizationId });
    await this.audit.record({
      organizationId: context.organizationId,
      type: "consent.recorded",
      payload: { consentId: consent.id, contactId: input.contactId, senderId: input.senderId, status: input.status, source, scope },
    });
    return consent;
  }
}
