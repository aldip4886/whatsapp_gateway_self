import { describe, expect, it } from "vitest";
import { QueueOperations } from "../../src/platform/queue-operations.js";

describe("QueueOperations", () => {
  it("returns queue health only to privileged operators", async () => {
    const operations = new QueueOperations([{
      inspect: async () => ({
        name: "campaign-dispatch",
        counts: { waiting: 2, active: 1, delayed: 0, failed: 1, completed: 10 },
        recentFailures: [{ jobId: "job-1", attemptsMade: 4, reason: "provider unavailable" }],
      }),
    }]);
    const admin = { userId: "admin-1", organizationId: "org-1", roles: ["ADMIN"] as const };
    const manager = { ...admin, roles: ["CAMPAIGN_MANAGER"] as const };

    await expect(operations.snapshot(admin)).resolves.toMatchObject([{ counts: { failed: 1 }, recentFailures: [{ jobId: "job-1" }] }]);
    await expect(operations.snapshot(manager)).rejects.toThrow("Permission denied: operations:read");
  });
});
