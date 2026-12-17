import type { Prisma } from "@prisma/client";
import type { AnalyticsFilter, CampaignAnalyticsRepository } from "../../modules/analytics/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

function dateFilter(from: Date | undefined, to: Date | undefined) {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
}

/** Zero until a start has finished; the queued count is stored at that moment. */
function skippedAtStart(campaign: { state: string; queuedRecipientCount: number; _count: { recipients: number } }, outcomeCount: number): number {
  const everyoneSkipped = campaign.state === "COMPLETED" && campaign.queuedRecipientCount === 0 && outcomeCount === 0;
  return campaign.queuedRecipientCount > 0 || everyoneSkipped ? Math.max(0, campaign._count.recipients - campaign.queuedRecipientCount) : 0;
}

export class PrismaCampaignAnalyticsRepository implements CampaignAnalyticsRepository {
  constructor(private readonly database: DatabaseClient) {}

  async report(organizationId: string, filter: AnalyticsFilter) {
    const createdAt = dateFilter(filter.from, filter.to);
    const occurredAt = dateFilter(filter.from, filter.to);
    const outcomeWhere: Prisma.MessageSendOutcomeWhereInput = {
      organizationId,
      ...(filter.campaignId ? { campaignId: filter.campaignId } : {}),
      ...(createdAt ? { createdAt } : {}),
    };
    const replyWhere: Prisma.CampaignReplyWhereInput = {
      organizationId,
      ...(filter.campaignId ? { campaignId: filter.campaignId } : {}),
      ...(occurredAt ? { occurredAt } : {}),
    };
    const [outcomes, replies] = await Promise.all([
      this.database.messageSendOutcome.findMany({
        where: outcomeWhere,
        select: {
          campaignId: true,
          recipientSnapshotId: true,
          recipientId: true,
          status: true,
          providerMessageId: true,
          providerStatusAt: true,
          failureClass: true,
          errorReason: true,
          createdAt: true,
        },
      }),
      this.database.campaignReply.findMany({
        where: replyWhere,
        select: { campaignId: true, recipientSnapshotId: true },
      }),
    ]);

    const campaignIds = [...new Set([...outcomes.map(({ campaignId }) => campaignId), ...replies.map(({ campaignId }) => campaignId)])];
    const campaignWhere: Prisma.CampaignWhereInput = {
      organizationId,
      ...(filter.campaignId
        ? { id: filter.campaignId }
        : {
            OR: [
              ...(createdAt ? [{ createdAt }] : []),
              { id: { in: campaignIds } },
            ],
          }),
    };
    const campaigns = await this.database.campaign.findMany({
      where: campaignWhere,
      select: { id: true, name: true, createdAt: true, state: true, queuedRecipientCount: true, _count: { select: { recipients: true } } },
      orderBy: { createdAt: "desc" },
    });

    const outcomesByCampaign = new Map<string, typeof outcomes>();
    for (const outcome of outcomes) {
      const campaignOutcomes = outcomesByCampaign.get(outcome.campaignId) ?? [];
      campaignOutcomes.push(outcome);
      outcomesByCampaign.set(outcome.campaignId, campaignOutcomes);
    }
    const repliesByCampaign = new Map<string, typeof replies>();
    for (const reply of replies) {
      const campaignReplies = repliesByCampaign.get(reply.campaignId) ?? [];
      campaignReplies.push(reply);
      repliesByCampaign.set(reply.campaignId, campaignReplies);
    }

    return campaigns.map((campaign) => {
        const campaignReplies = repliesByCampaign.get(campaign.id) ?? [];
        const campaignOutcomes = outcomesByCampaign.get(campaign.id) ?? [];
        return {
          campaignId: campaign.id,
          campaignName: campaign.name,
          audienceRecipientCount: campaign._count.recipients,
          outcomes: campaignOutcomes,
          skippedAtStart: skippedAtStart(campaign, campaignOutcomes.length),
          isCancelled: campaign.state === "CANCELLED",
          replyCount: campaignReplies.length,
          replyingRecipientCount: new Set(campaignReplies.map(({ recipientSnapshotId }) => recipientSnapshotId)).size,
        };
      });
  }

  async exportRows(organizationId: string, filter: AnalyticsFilter) {
    const createdAt = dateFilter(filter.from, filter.to);
    const outcomes = await this.database.messageSendOutcome.findMany({
      where: {
        organizationId,
        ...(filter.campaignId ? { campaignId: filter.campaignId } : {}),
        ...(createdAt ? { createdAt } : {}),
      },
      orderBy: [{ campaignId: "asc" }, { createdAt: "asc" }],
      select: {
        campaignId: true,
        recipientSnapshotId: true,
        recipientId: true,
        status: true,
        providerMessageId: true,
        providerStatusAt: true,
        failureClass: true,
        errorReason: true,
        createdAt: true,
      },
    });
    const campaignIds = [...new Set(outcomes.map(({ campaignId }) => campaignId))];
    const campaigns = await this.database.campaign.findMany({
      where: { organizationId, id: { in: campaignIds } },
      select: { id: true, name: true },
    });
    const campaignNames = new Map(campaigns.map(({ id, name }) => [id, name]));
    return outcomes.map((outcome) => ({ ...outcome, campaignName: campaignNames.get(outcome.campaignId) ?? "" }));
  }
}
