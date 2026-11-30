import type { DatabaseClient } from "../adapters/database/prisma-client.js";

const settledStatuses = ["CANCELLED", "SENT", "DELIVERED", "READ", "FAILED"] as const;

export async function completeCampaignIfSettled(database: DatabaseClient, campaignId: string): Promise<void> {
  const campaign = await database.campaign.findUnique({
    where: { id: campaignId },
    select: { organizationId: true, state: true, queuedRecipientCount: true },
  });
  if (!campaign || campaign.state !== "RUNNING" || campaign.queuedRecipientCount === 0) return;

  const settledCount = await database.messageSendOutcome.count({
    where: { campaignId, status: { in: [...settledStatuses] } },
  });
  if (settledCount < campaign.queuedRecipientCount) return;

  const result = await database.campaign.updateMany({ where: { id: campaignId, state: "RUNNING" }, data: { state: "COMPLETED" } });
  if (result.count !== 1) return;
  await database.auditLog.create({
    data: {
      organizationId: campaign.organizationId,
      type: "campaign.state.changed",
      payload: { campaignId, from: "RUNNING", to: "COMPLETED", settledRecipientCount: settledCount },
    },
  });
}
