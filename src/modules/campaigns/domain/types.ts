import type { DispatchCommand, OutboundMessage } from "../../messaging/domain/types.js";

export type CampaignState = "DRAFT" | "SCHEDULED" | "QUEUED" | "RUNNING" | "PAUSED" | "CANCELLED" | "COMPLETED" | "FAILED";

export type CampaignForDispatch = {
  id: string;
  organizationId: string;
  senderId: string;
  state: CampaignState;
  approved: boolean;
  approvalThreshold: number;
  message: OutboundMessage;
};

export type CampaignRecipientSnapshot = {
  recipientSnapshotId: string;
  recipientId: string;
  phoneE164: string;
};

export interface CampaignRepository {
  getForDispatch(campaignId: string): Promise<CampaignForDispatch | null>;
}

export interface RecipientSnapshotRepository {
  list(campaignId: string): Promise<readonly CampaignRecipientSnapshot[]>;
}

export type ValidatedCampaign = DispatchCommand;
