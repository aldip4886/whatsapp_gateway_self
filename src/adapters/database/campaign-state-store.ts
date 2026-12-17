import type { CampaignStateStore } from "../../modules/campaigns/application/campaign-controls.js";
import type { ClaimedCampaign, ScheduledCampaignStore } from "../../modules/campaigns/application/scheduled-campaigns.js";
import type { CampaignState } from "../../modules/campaigns/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

const CLAIM_CANDIDATES = 20;

export class PrismaCampaignStateStore implements CampaignStateStore, ScheduledCampaignStore {
  constructor(private readonly database: DatabaseClient) {}

  async get(campaignId: string) {
    const campaign = await this.database.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, organizationId: true, state: true, scheduledAt: true, queuedRecipientCount: true },
    });
    return campaign;
  }

  async transition(campaignId: string, from: CampaignState, to: CampaignState): Promise<void> {
    const result = await this.database.campaign.updateMany({
      where: { id: campaignId, state: from },
      // Only "send now" queues through here. Its start time lets the scheduler finish an interrupted start.
      data: { state: to, ...(to === "QUEUED" ? { scheduledAt: new Date() } : {}) },
    });
    if (result.count !== 1) throw new Error("Campaign state changed concurrently; reload and retry.");
  }

  async startAfterDispatch(campaignId: string, queuedRecipientCount: number): Promise<CampaignState | null> {
    const target: CampaignState = queuedRecipientCount === 0 ? "COMPLETED" : "RUNNING";
    const result = await this.database.campaign.updateMany({
      where: { id: campaignId, state: "QUEUED" },
      data: { state: target, queuedRecipientCount },
    });
    return result.count === 1 ? target : null;
  }

  async approve(campaignId: string, organizationId: string): Promise<boolean> {
    const campaign = await this.database.campaign.findFirst({
      where: { id: campaignId, organizationId },
      select: { approved: true },
    });
    if (!campaign) throw new Error("Campaign was not found.");
    if (campaign.approved) return false;
    const result = await this.database.campaign.updateMany({
      where: { id: campaignId, organizationId, approved: false },
      data: { approved: true },
    });
    if (result.count === 1) return true;
    const latest = await this.database.campaign.findFirst({
      where: { id: campaignId, organizationId },
      select: { approved: true },
    });
    if (latest?.approved) return false;
    throw new Error("Campaign approval changed concurrently; reload and retry.");
  }

  async schedule(campaignId: string, organizationId: string, scheduledAt: Date): Promise<boolean> {
    const result = await this.database.campaign.updateMany({
      where: { id: campaignId, organizationId, state: "DRAFT" },
      data: { state: "SCHEDULED", scheduledAt },
    });
    return result.count === 1;
  }

  async claimNext({ now, interruptedBefore }: { now: Date; interruptedBefore: Date }): Promise<ClaimedCampaign | null> {
    for (;;) {
      const candidates = await this.database.campaign.findMany({
        where: {
          scheduledAt: { lte: now },
          OR: [{ state: "SCHEDULED" }, { state: "QUEUED", updatedAt: { lt: interruptedBefore } }],
        },
        orderBy: { scheduledAt: "asc" },
        take: CLAIM_CANDIDATES,
        select: { id: true, organizationId: true, state: true },
      });
      if (candidates.length === 0) return null;
      for (const { id, organizationId, state } of candidates) {
        const recovered = state === "QUEUED";
        // The condition repeats here so that only one worker wins each campaign.
        const claim = await this.database.campaign.updateMany({
          where: { id, state, scheduledAt: { lte: now }, ...(recovered ? { updatedAt: { lt: interruptedBefore } } : {}) },
          data: { state: "QUEUED", updatedAt: now },
        });
        if (claim.count === 1) return { id, organizationId, recovered };
      }
    }
  }

  async fail(campaignId: string, reason: string): Promise<boolean> {
    const result = await this.database.campaign.updateMany({
      where: { id: campaignId, state: "QUEUED" },
      data: { state: "FAILED", failureReason: reason },
    });
    return result.count === 1;
  }
}
