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
};

export type CampaignMetrics = {
  campaignId: string;
  campaignName: string;
  recipientCount: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  replies: number;
  deliveryRate: number;
  readRate: number;
  replyRate: number;
};

export interface CampaignAnalyticsRepository {
  report(organizationId: string, filter: AnalyticsFilter): Promise<readonly CampaignAnalyticsData[]>;
  exportRows(organizationId: string, filter: AnalyticsFilter): Promise<readonly (CampaignOutcomeForAnalytics & { campaignName: string })[]>;
}
