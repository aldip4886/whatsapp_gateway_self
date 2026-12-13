import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { SenderRepository, SenderSummary } from "../domain/sender.js";

/** Lets campaign authors pick a sender without knowing its database ID. */
export class SenderDirectory {
  constructor(private readonly repository: SenderRepository) {}

  async listActive(context: AuthorizationContext): Promise<readonly SenderSummary[]> {
    requirePermission(context, "campaign:read");
    return this.repository.listActive(context.organizationId);
  }
}
