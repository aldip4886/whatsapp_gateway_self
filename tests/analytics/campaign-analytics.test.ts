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
});
