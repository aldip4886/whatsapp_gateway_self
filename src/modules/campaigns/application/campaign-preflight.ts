import type { ConsentPolicy } from "../../contacts/domain/types.js";
import type {
  CampaignRepository,
  RecipientSnapshotRepository,
  ValidatedCampaign,
} from "../domain/types.js";

export type CampaignPreflightDependencies = {
  campaigns: CampaignRepository;
  recipients: RecipientSnapshotRepository;
  consent: ConsentPolicy;
};

export class CampaignPreflightError extends Error {
  constructor(
    readonly code:
      | "CAMPAIGN_NOT_FOUND"
      | "CAMPAIGN_NOT_DISPATCHABLE"
      | "CAMPAIGN_APPROVAL_REQUIRED"
      | "CAMPAIGN_HAS_NO_RECIPIENTS"
      | "CAMPAIGN_RECIPIENT_SUPPRESSED",
    message: string,
  ) {
    super(message);
    this.name = "CampaignPreflightError";
  }
}

export class CampaignPreflight {
  constructor(private readonly dependencies: CampaignPreflightDependencies) {}

  async validate(campaignId: string): Promise<ValidatedCampaign> {
    const campaign = await this.dependencies.campaigns.getForDispatch(campaignId);
    if (!campaign) {
      throw new CampaignPreflightError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    }

    if (campaign.state !== "DRAFT" && campaign.state !== "SCHEDULED" && campaign.state !== "QUEUED") {
      throw new CampaignPreflightError(
        "CAMPAIGN_NOT_DISPATCHABLE",
        `Campaign cannot be dispatched from state ${campaign.state}.`,
      );
    }

    const recipients = await this.dependencies.recipients.list(campaignId);
    if (recipients.length === 0) {
      throw new CampaignPreflightError(
        "CAMPAIGN_HAS_NO_RECIPIENTS",
        "Campaign must have at least one recipient.",
      );
    }

    if (recipients.length > campaign.approvalThreshold && !campaign.approved) {
      throw new CampaignPreflightError(
        "CAMPAIGN_APPROVAL_REQUIRED",
        "Campaign approval is required above the configured recipient threshold.",
      );
    }

    for (const recipient of recipients) {
      const decision = await this.dependencies.consent.check({
        organizationId: campaign.organizationId,
        senderId: campaign.senderId,
        recipientId: recipient.recipientId,
      });
      if (!decision.eligible) {
        throw new CampaignPreflightError(
          "CAMPAIGN_RECIPIENT_SUPPRESSED",
          `Recipient ${recipient.recipientId} is not eligible: ${decision.reason}.`,
        );
      }
    }

    return {
      campaignId: campaign.id,
      organizationId: campaign.organizationId,
      senderId: campaign.senderId,
      approvalThreshold: campaign.approvalThreshold,
      approved: campaign.approved,
      message: campaign.message,
      recipients,
    };
  }
}
