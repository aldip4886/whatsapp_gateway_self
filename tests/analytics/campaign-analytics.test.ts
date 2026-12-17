import { describe, expect, it } from "vitest";
import { CampaignAnalyticsService, renderCampaignCsv } from "../../src/modules/analytics/application/campaign-analytics.js";
import type { CampaignAnalyticsRepository } from "../../src/modules/analytics/domain/types.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const analyst: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["ANALYST"] };
const campaignId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("campaign analytics", () => {
  it("reports reconciled outcome counts and response rates", async () => {
    const repository: CampaignAnalyticsRepository = {
      report: async () => [{
        campaignId,
        campaignName: "Update",
        audienceRecipientCount: 2,
        outcomes: [
          { campaignId, recipientSnapshotId: "r1", recipientId: "c1", status: "DELIVERED", providerMessageId: "wamid.1", providerStatusAt: new Date(), failureClass: null, errorReason: null, createdAt: new Date() },
          { campaignId, recipientSnapshotId: "r2", recipientId: "c2", status: "FAILED", providerMessageId: null, providerStatusAt: null, failureClass: "PERMANENT", errorReason: "invalid recipient", createdAt: new Date() },
        ],
        replyCount: 1,
        replyingRecipientCount: 1,
        skippedAtStart: 0,
        isCancelled: false,
      }],
      exportRows: async () => [],
    };

    await expect(new CampaignAnalyticsService(repository).report(analyst, { campaignId })).resolves.toEqual([{
      campaignId,
      campaignName: "Update",
      recipientCount: 2,
      sent: 1,
      delivered: 1,
      read: 0,
      failed: 1,
      suppressed: 0,
      cancelled: 0,
      pending: 0,
      failureReasons: [{ reason: "invalid recipient", count: 1 }],
      replies: 1,
      deliveryRate: 100,
      readRate: 0,
      replyRate: 100,
    }]);
  });

  it("quotes CSV fields and neutralizes spreadsheet formulas", () => {
    expect(renderCampaignCsv([{
      campaignName: "=1+1",
      campaignId: "campaign-1",
      recipientSnapshotId: "snapshot-1",
      recipientId: "contact-1",
      status: "FAILED",
      providerMessageId: null,
      providerStatusAt: null,
      failureClass: "PERMANENT",
      errorReason: "bad, \"number\"",
    }])).toContain("\"'=1+1\"");
    expect(renderCampaignCsv([{
      campaignName: "Update",
      campaignId: "campaign-1",
      recipientSnapshotId: "snapshot-1",
      recipientId: "contact-1",
      status: "FAILED",
      providerMessageId: null,
      providerStatusAt: null,
      failureClass: "PERMANENT",
      errorReason: "bad, \"number\"",
    }])).toContain('"bad, ""number"""');
  });

  it("rejects access without analytics permission", async () => {
    const apiUser: AuthorizationContext = { ...analyst, roles: ["API_USER"] };
    const service = new CampaignAnalyticsService({ report: async () => [], exportRows: async () => [] });
    await expect(service.report(apiUser, {})).rejects.toThrow("Permission denied: analytics:read");
  });

  it("separates recipients without consent from failures and accounts for everyone", async () => {
    const outcome = (id: string, status: string, failureClass: string | null = null, errorReason: string | null = null) =>
      ({ campaignId, recipientSnapshotId: id, recipientId: id, status, providerMessageId: null, providerStatusAt: null, failureClass, errorReason, createdAt: new Date() });
    const service = new CampaignAnalyticsService({
      report: async () => [{
        campaignId, campaignName: "Update", audienceRecipientCount: 10, skippedAtStart: 2, isCancelled: false, replyCount: 0, replyingRecipientCount: 0,
        outcomes: [
          outcome("1", "READ"),
          outcome("2", "FAILED", "PERMANENT", "Undeliverable"),
          outcome("3", "FAILED", "PERMANENT", "Undeliverable"),
          outcome("4", "FAILED", "PERMANENT", null),
          outcome("5", "FAILED", "POLICY_CONSENT", "Recipient is not eligible: SUPPRESSED."),
          outcome("6", "CANCELLED"),
          outcome("7", "UNKNOWN"),
        ],
      }],
      exportRows: async () => [],
    });

    await expect(service.report(analyst, { campaignId })).resolves.toMatchObject([{
      recipientCount: 10, sent: 1, failed: 3, suppressed: 3, cancelled: 1, pending: 2,
      failureReasons: [{ reason: "Undeliverable", count: 2 }, { reason: "Unknown reason", count: 1 }],
    }]);
  });

  it("counts recipients of a cancelled campaign who were never reached as cancelled, not pending", async () => {
    const service = new CampaignAnalyticsService({
      report: async () => [{
        campaignId, campaignName: "Update", audienceRecipientCount: 5, skippedAtStart: 0, isCancelled: true, replyCount: 0, replyingRecipientCount: 0,
        outcomes: ["SENT", "CANCELLED", "UNKNOWN"].map((status, index) => ({ campaignId, recipientSnapshotId: `r${index}`, recipientId: `c${index}`, status, providerMessageId: null, providerStatusAt: null, failureClass: null, errorReason: null, createdAt: new Date() })),
      }],
      exportRows: async () => [],
    });

    await expect(service.report(analyst, { campaignId })).resolves.toMatchObject([{ sent: 1, cancelled: 3, pending: 1 }]);
  });
});
