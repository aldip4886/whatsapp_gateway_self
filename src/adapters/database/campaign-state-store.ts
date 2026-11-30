import type { CampaignStateStore } from "../../modules/campaigns/application/campaign-controls.js";
import type { CampaignState } from "../../modules/campaigns/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaCampaignStateStore implements CampaignStateStore {
  constructor(private readonly database: DatabaseClient) {}

  async get(campaignId: string) {
    const campaign = await this.database.campaign.findUnique({
      where: { id: campaignId },
      select: { id: true, organizationId: true, state: true },
    });
    return campaign;
  }

  async transition(campaignId: string, from: CampaignState, to: CampaignState): Promise<void> {
    const result = await this.database.campaign.updateMany({
      where: { id: campaignId, state: from },
      data: { state: to },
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
}
