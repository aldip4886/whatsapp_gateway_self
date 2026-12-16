import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AccountEventRepository, AccountEventSummary } from "../domain/account-event.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** Shows admins Meta's account-level changes (restrictions, reviews, quality) without raw webhook payloads. */
export class AccountEventLog {
  constructor(private readonly repository: AccountEventRepository) {}

  async listRecent(context: AuthorizationContext, limit = DEFAULT_LIMIT): Promise<readonly AccountEventSummary[]> {
    requirePermission(context, "operations:read");
    return this.repository.listRecent(context.organizationId, Math.min(Math.max(limit, 1), MAX_LIMIT));
  }
}
