import type { ConsentPolicy } from "../../contacts/domain/types.js";
import type {
  CampaignForDispatch,
  CampaignRecipientSnapshot,
  CampaignRepository,
  RecipientSnapshotRepository,
  ValidatedCampaign,
} from "../domain/types.js";
import { contactFieldKeys, fixedMessage, type CampaignMessage } from "../domain/personalization.js";
import type { TemplateDispatchValidator } from "../../templates/application/template-catalog.js";

export type CampaignPreflightDependencies = {
  campaigns: CampaignRepository;
  recipients: RecipientSnapshotRepository;
  consent: ConsentPolicy;
  templates?: TemplateDispatchValidator;
};

export class CampaignPreflightError extends Error {
  constructor(
    readonly code:
      | "CAMPAIGN_NOT_FOUND"
      | "CAMPAIGN_NOT_DISPATCHABLE"
      | "CAMPAIGN_APPROVAL_REQUIRED"
      | "CAMPAIGN_HAS_NO_RECIPIENTS"
      | "CAMPAIGN_RECIPIENT_SUPPRESSED"
      | "CAMPAIGN_TEMPLATE_INVALID",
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

    if (campaign.message.kind === "template") {
      if (!this.dependencies.templates) {
        throw new CampaignPreflightError("CAMPAIGN_TEMPLATE_INVALID", "Template catalog is unavailable.");
      }
      const variables = this.completeVariables(campaign.message, recipients);
      try {
        const template = await this.dependencies.templates.validateForDispatch({
          organizationId: campaign.organizationId,
          templateId: campaign.message.templateId,
          language: campaign.message.language,
          variables,
        });
        if (template.language !== campaign.message.language) {
          throw new Error("Campaign template language does not match the approved template.");
        }
        if ((template.parameterFormat ?? "POSITIONAL") !== (campaign.message.parameterFormat ?? "POSITIONAL")) {
          throw new Error("Campaign template parameter format changed; edit the draft to revalidate it.");
        }
      } catch (error) {
        throw new CampaignPreflightError(
          "CAMPAIGN_TEMPLATE_INVALID",
          error instanceof Error ? error.message : "Campaign template is invalid.",
        );
      }
    }

    if (!(await this.hasEligibleRecipient(campaign, recipients))) {
      throw new CampaignPreflightError(
        "CAMPAIGN_RECIPIENT_SUPPRESSED",
        "No recipient is eligible: every contact lacks consent or has opted out.",
      );
    }

    return {
      campaignId: campaign.id,
      organizationId: campaign.organizationId,
      senderId: campaign.senderId,
      approvalThreshold: campaign.approvalThreshold,
      approved: campaign.approved,
      message: fixedMessage(campaign.message),
      recipients,
    };
  }

  /**
   * Every recipient has the same variable keys, so one complete set is enough
   * for the catalog check once each stored value is known to be present.
   */
  private completeVariables(
    message: Extract<CampaignMessage, { kind: "template" }>,
    recipients: readonly CampaignRecipientSnapshot[],
  ): Record<string, string> {
    const keys = contactFieldKeys(message);
    const incomplete = recipients.filter((recipient) => keys.some((key) => !recipient.variables?.[key]?.trim()));
    if (incomplete.length > 0) {
      throw new CampaignPreflightError(
        "CAMPAIGN_TEMPLATE_INVALID",
        `${incomplete.length} of ${recipients.length} recipients have no value for a personalized variable; save the draft again.`,
      );
    }
    const fixed = fixedMessage(message);
    return { ...(fixed.kind === "template" ? fixed.variables : {}), ...recipients[0]?.variables };
  }

  /** Dispatch skips and counts ineligible recipients, so one opt-out must not block the others. */
  private async hasEligibleRecipient(
    campaign: CampaignForDispatch,
    recipients: readonly CampaignRecipientSnapshot[],
  ): Promise<boolean> {
    for (const { recipientId } of recipients) {
      const decision = await this.dependencies.consent.check({
        organizationId: campaign.organizationId,
        senderId: campaign.senderId,
        recipientId,
      });
      if (decision.eligible) return true;
    }
    return false;
  }
}
