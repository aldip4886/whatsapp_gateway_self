import type { DatabaseClient } from "./prisma-client.js";
import type { CampaignRepository } from "../../modules/campaigns/domain/types.js";

export class PrismaCampaignRepository implements CampaignRepository {
  constructor(private readonly database: DatabaseClient) {}

  async getForDispatch(campaignId: string) {
    const campaign = await this.database.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign) return null;

    return {
      id: campaign.id,
      organizationId: campaign.organizationId,
      senderId: campaign.senderId,
      state: campaign.state,
      approved: campaign.approved,
      approvalThreshold: campaign.approvalThreshold,
      message: campaign.message as never,
    };
  }
}
