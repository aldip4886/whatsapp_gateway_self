import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { CAMPAIGN_STATES, type CampaignDetail, type CampaignQueryRepository, type CampaignState } from "../domain/types.js";

function isCampaignState(value: string): value is CampaignState {
  return (CAMPAIGN_STATES as readonly string[]).includes(value);
}

/** Read-only campaign views for the operator UI. */
export class CampaignQueryService {
  constructor(private readonly repository: CampaignQueryRepository) {}

  async list(context: AuthorizationContext, input: { state?: string }): Promise<readonly CampaignDetail[]> {
    requirePermission(context, "campaign:read");
    if (input.state !== undefined && !isCampaignState(input.state)) throw new Error("Invalid campaign state filter.");
    return this.repository.list(context.organizationId, input.state);
  }

  async get(context: AuthorizationContext, campaignId: string): Promise<CampaignDetail> {
    requirePermission(context, "campaign:read");
    const campaign = await this.repository.get(context.organizationId, campaignId);
    if (!campaign) throw new Error("Campaign was not found in the authorized organization.");
    return campaign;
  }
}
