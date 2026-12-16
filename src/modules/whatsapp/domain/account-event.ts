import type { AccountEventField } from "./provider.js";

/** An account-level change Meta reported for one of the organization's WABAs. */
export type AccountEventSummary = {
  id: string;
  wabaProviderAccountId: string;
  field: AccountEventField | string;
  event: string;
  details: unknown;
  occurredAt: Date;
};

export interface AccountEventRepository {
  listRecent(organizationId: string, limit: number): Promise<readonly AccountEventSummary[]>;
}
