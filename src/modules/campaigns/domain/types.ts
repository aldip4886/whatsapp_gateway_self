import type { DispatchCommand } from "../../messaging/domain/types.js";
import type { CampaignMessage } from "./personalization.js";

export type CampaignState = "DRAFT" | "SCHEDULED" | "QUEUED" | "RUNNING" | "PAUSED" | "CANCELLED" | "COMPLETED" | "FAILED";

export type CampaignForDispatch = {
  id: string;
  organizationId: string;
  senderId: string;
  state: CampaignState;
  approved: boolean;
  approvalThreshold: number;
  message: CampaignMessage;
};

export const CAMPAIGN_STATES: readonly CampaignState[] = ["DRAFT", "SCHEDULED", "QUEUED", "RUNNING", "PAUSED", "CANCELLED", "COMPLETED", "FAILED"];

/** `lists` holds exactly one participant list. */
export type CampaignAudienceSource = "contacts" | "tags" | "groups" | "segments" | "lists";

export type CampaignAudience = {
  source: CampaignAudienceSource;
  ids: readonly string[];
};

export type CampaignDetail = {
  id: string;
  name: string;
  state: CampaignState;
  approved: boolean;
  recipientCount: number;
  updatedAt: Date;
  scheduledAt?: Date;
  /** Present when an automatic start failed. */
  failureReason?: string;
  senderId: string;
  approvalThreshold: number;
  message: CampaignMessage;
  /** Null for campaigns created before the selection was stored. */
  audience: CampaignAudience | null;
};

export interface CampaignQueryRepository {
  list(organizationId: string, state?: CampaignState): Promise<readonly CampaignDetail[]>;
  get(organizationId: string, campaignId: string): Promise<CampaignDetail | null>;
}

export type CampaignRecipientSnapshot = {
  recipientSnapshotId: string;
  recipientId: string;
  phoneE164: string;
  variables?: Readonly<Record<string, string>>;
};

export interface CampaignRepository {
  getForDispatch(campaignId: string): Promise<CampaignForDispatch | null>;
}

export interface RecipientSnapshotRepository {
  list(campaignId: string): Promise<readonly CampaignRecipientSnapshot[]>;
}

export type ValidatedCampaign = DispatchCommand;
