export type AnalyticsFilter = {
  campaignId?: string;
  from?: Date;
  to?: Date;
};

export type CampaignOutcomeForAnalytics = {
  campaignId: string;
  recipientSnapshotId: string;
  recipientId: string;
  status: string;
  providerMessageId: string | null;
  providerStatusAt: Date | null;
  failureClass: string | null;
  errorReason: string | null;
  createdAt: Date;
};

export type CampaignAnalyticsData = {
  campaignId: string;
  campaignName: string;
  audienceRecipientCount: number;
  outcomes: readonly CampaignOutcomeForAnalytics[];
  replyCount: number;
  replyingRecipientCount: number;
  /** Recipients without consent that were left out when the campaign started. */
  skippedAtStart: number;
  isCancelled: boolean;
};

export type CampaignMetrics = {
  campaignId: string;
  campaignName: string;
  recipientCount: number;
  sent: number;
  delivered: number;
  read: number;
  /** Failed sends, excluding recipients skipped for lack of consent. */
  failed: number;
  /** Not sent because the recipient has no consent or opted out. */
  suppressed: number;
  cancelled: number;
  /** Not sent yet, or the provider result is still unknown. */
  pending: number;
  /** The most frequent reasons first, at most ten. */
  failureReasons: ReadonlyArray<{ reason: string; count: number }>;
  replies: number;
  deliveryRate: number;
  readRate: number;
  replyRate: number;
};

export interface CampaignAnalyticsRepository {
  report(organizationId: string, filter: AnalyticsFilter): Promise<readonly CampaignAnalyticsData[]>;
  exportRows(organizationId: string, filter: AnalyticsFilter): Promise<readonly (CampaignOutcomeForAnalytics & { campaignName: string })[]>;
}
