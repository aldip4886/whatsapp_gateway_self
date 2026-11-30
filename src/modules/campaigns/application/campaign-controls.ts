import type { CampaignState } from "../domain/types.js";
import type { AuditWriter } from "../../../platform/audit.js";

const allowedTransitions: Record<CampaignState, readonly CampaignState[]> = {
  DRAFT: ["SCHEDULED", "QUEUED", "CANCELLED"],
  SCHEDULED: ["QUEUED", "PAUSED", "CANCELLED"],
  QUEUED: ["RUNNING", "PAUSED", "CANCELLED", "FAILED"],
  RUNNING: ["COMPLETED", "PAUSED", "CANCELLED", "FAILED"],
  PAUSED: ["QUEUED", "RUNNING", "CANCELLED"],
  CANCELLED: [],
  COMPLETED: [],
  FAILED: ["QUEUED", "CANCELLED"],
};

export interface CampaignStateStore {
  get(campaignId: string): Promise<{ id: string; organizationId: string; state: CampaignState } | null>;
  transition(campaignId: string, from: CampaignState, to: CampaignState): Promise<void>;
}

export class CampaignControlError extends Error {
  constructor(readonly code: "CAMPAIGN_NOT_FOUND" | "INVALID_CAMPAIGN_TRANSITION", message: string) {
    super(message);
    this.name = "CampaignControlError";
  }
}

export class CampaignControls {
  constructor(private readonly store: CampaignStateStore, private readonly audit: AuditWriter) {}

  async transition(campaignId: string, to: CampaignState): Promise<void> {
    const campaign = await this.store.get(campaignId);
    if (!campaign) throw new CampaignControlError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    if (!allowedTransitions[campaign.state].includes(to)) {
      throw new CampaignControlError("INVALID_CAMPAIGN_TRANSITION", `Cannot transition campaign from ${campaign.state} to ${to}.`);
    }
    await this.store.transition(campaignId, campaign.state, to);
    await this.audit.record({
      organizationId: campaign.organizationId,
      type: "campaign.state.changed",
      payload: { campaignId, from: campaign.state, to },
    });
  }
}
