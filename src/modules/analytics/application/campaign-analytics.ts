import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AnalyticsFilter, CampaignAnalyticsRepository, CampaignMetrics, CampaignOutcomeForAnalytics } from "../domain/types.js";

function percentage(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : Math.round((numerator / denominator) * 10_000) / 100;
}

const MAX_FAILURE_REASONS = 10;

function isSuppressed(outcome: CampaignOutcomeForAnalytics): boolean {
  return outcome.status === "FAILED" && outcome.failureClass === "POLICY_CONSENT";
}

function countReasons(failures: readonly CampaignOutcomeForAnalytics[]): CampaignMetrics["failureReasons"] {
  const counts = new Map<string, number>();
  for (const { errorReason } of failures) {
    const reason = errorReason ?? "Unknown reason";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts].map(([reason, count]) => ({ reason, count })).sort((left, right) => right.count - left.count).slice(0, MAX_FAILURE_REASONS);
}

function csvCell(value: string | number | Date | null): string {
  let text = value instanceof Date ? value.toISOString() : value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function renderCampaignCsv(rows: readonly {
  campaignName: string;
  campaignId: string;
  recipientSnapshotId: string;
  recipientId: string;
  status: string;
  providerMessageId: string | null;
  providerStatusAt: Date | null;
  failureClass: string | null;
  errorReason: string | null;
}[]): string {
  const headers = ["campaign_name", "campaign_id", "recipient_snapshot_id", "recipient_id", "status", "provider_message_id", "provider_status_at", "failure_class", "error_reason"];
  const values = rows.map((row) => [
    row.campaignName,
    row.campaignId,
    row.recipientSnapshotId,
    row.recipientId,
    row.status,
    row.providerMessageId,
    row.providerStatusAt,
    row.failureClass,
    row.errorReason,
  ]);
  return [headers, ...values].map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export class CampaignAnalyticsService {
  constructor(private readonly repository: CampaignAnalyticsRepository) {}

  async report(context: AuthorizationContext, filter: AnalyticsFilter): Promise<readonly CampaignMetrics[]> {
    requirePermission(context, "analytics:read");
    this.validateFilter(filter);
    const campaigns = await this.repository.report(context.organizationId, filter);
    return campaigns.map((campaign) => {
      const hasPeriod = filter.from !== undefined || filter.to !== undefined;
      const recipientCount = hasPeriod
        ? new Set(campaign.outcomes.map((outcome) => outcome.recipientSnapshotId)).size
        : campaign.audienceRecipientCount;
      const sent = campaign.outcomes.filter((outcome) => ["SENT", "DELIVERED", "READ"].includes(outcome.status)).length;
      const delivered = campaign.outcomes.filter((outcome) => ["DELIVERED", "READ"].includes(outcome.status)).length;
      const read = campaign.outcomes.filter((outcome) => outcome.status === "READ").length;
      const failures = campaign.outcomes.filter((outcome) => outcome.status === "FAILED" && !isSuppressed(outcome));
      const suppressed = campaign.outcomes.filter(isSuppressed).length + (hasPeriod ? 0 : campaign.skippedAtStart);
      // Once a campaign is cancelled, recipients without an outcome will never be sent.
      const unreached = campaign.isCancelled && !hasPeriod ? Math.max(0, recipientCount - campaign.outcomes.length - campaign.skippedAtStart) : 0;
      const cancelled = campaign.outcomes.filter((outcome) => outcome.status === "CANCELLED").length + unreached;
      return {
        campaignId: campaign.campaignId,
        campaignName: campaign.campaignName,
        recipientCount,
        sent,
        delivered,
        read,
        failed: failures.length,
        suppressed,
        cancelled,
        pending: Math.max(0, recipientCount - sent - failures.length - suppressed - cancelled),
        failureReasons: countReasons(failures),
        replies: campaign.replyCount,
        deliveryRate: percentage(delivered, sent),
        readRate: percentage(read, delivered),
        replyRate: percentage(campaign.replyingRecipientCount, delivered),
      };
    });
  }

  async exportCsv(context: AuthorizationContext, filter: AnalyticsFilter): Promise<string> {
    requirePermission(context, "analytics:read");
    this.validateFilter(filter);
    return renderCampaignCsv(await this.repository.exportRows(context.organizationId, filter));
  }

  private validateFilter(filter: AnalyticsFilter): void {
    if (filter.from && !Number.isFinite(filter.from.getTime())) throw new Error("Invalid analytics start date.");
    if (filter.to && !Number.isFinite(filter.to.getTime())) throw new Error("Invalid analytics end date.");
    if (filter.from && filter.to && filter.from > filter.to) throw new Error("Analytics start date must be before the end date.");
    if (!filter.campaignId && !filter.from && !filter.to) throw new Error("Specify a campaign ID or a time period for analytics.");
    if (filter.campaignId && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(filter.campaignId)) {
      throw new Error("Invalid campaign ID; expected a UUID.");
    }
  }
}
