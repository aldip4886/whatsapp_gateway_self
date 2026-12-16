import { describe, expect, it } from "vitest";
import { AccountEventLog } from "../../src/modules/whatsapp/application/account-event-log.js";
import type { AccountEventSummary } from "../../src/modules/whatsapp/domain/account-event.js";

const summary: AccountEventSummary = {
  id: "event-1",
  wabaProviderAccountId: "meta-waba-1",
  field: "account_update",
  event: "ACCOUNT_RESTRICTION",
  details: { event: "ACCOUNT_RESTRICTION" },
  occurredAt: new Date("2026-12-16T09:00:00.000Z"),
};

describe("AccountEventLog", () => {
  it("lists recent account events of the caller's organization, newest first, with a bounded limit", async () => {
    const calls: Array<{ organizationId: string; limit: number }> = [];
    const log = new AccountEventLog({ listRecent: async (organizationId, limit) => { calls.push({ organizationId, limit }); return [summary]; } });
    const admin = { userId: "u", organizationId: "org-1", roles: ["ADMIN"] as const };

    await expect(log.listRecent(admin)).resolves.toEqual([summary]);
    await log.listRecent(admin, 500);
    await log.listRecent(admin, 0);

    expect(calls).toEqual([
      { organizationId: "org-1", limit: 20 },
      { organizationId: "org-1", limit: 100 },
      { organizationId: "org-1", limit: 1 },
    ]);
  });

  it("requires operations read permission", async () => {
    const log = new AccountEventLog({ listRecent: async () => [summary] });

    await expect(log.listRecent({ userId: "u", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] })).rejects.toThrow("Permission denied");
  });
});
