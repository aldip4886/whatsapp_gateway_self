import { describe, expect, it } from "vitest";
import { PrismaCampaignAnalyticsRepository } from "../../src/adapters/database/campaign-analytics-repository.js";

const campaignId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

function skippedFor(campaign: { state: string; queuedRecipientCount: number }, outcomes: unknown[] = []) {
  const repository = new PrismaCampaignAnalyticsRepository({
    messageSendOutcome: { findMany: async () => outcomes },
    campaignReply: { findMany: async () => [] },
    campaign: { findMany: async () => [{ id: campaignId, name: "P", createdAt: new Date(), _count: { recipients: 10 }, ...campaign }] },
  } as never);
  return repository.report("org-1", { campaignId }).then(([data]) => data!.skippedAtStart);
}

describe("recipients skipped when a campaign started", () => {
  it.each([
    ["RUNNING", 8, 2],
    ["COMPLETED", 10, 0],
    ["COMPLETED", 0, 10],
    ["PAUSED", 8, 2],
    ["DRAFT", 0, 0],
    ["SCHEDULED", 0, 0],
    ["QUEUED", 0, 0],
    ["PAUSED", 0, 0],
    ["FAILED", 0, 0],
  ])("for %s with %i queued is %i", async (state, queuedRecipientCount, expected) => {
    await expect(skippedFor({ state, queuedRecipientCount })).resolves.toBe(expected);
  });

  it("is zero for old campaigns that sent messages before the queued count was stored", async () => {
    await expect(skippedFor({ state: "COMPLETED", queuedRecipientCount: 0 }, [{ campaignId, recipientSnapshotId: "r1", status: "SENT" }])).resolves.toBe(0);
  });
});
