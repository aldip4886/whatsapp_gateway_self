import { describe, expect, it } from "vitest";
import { CampaignService } from "../../src/modules/campaigns/application/campaign-service.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const manager: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] };

function createService() {
  const jobs: unknown[] = [];
  const service = new CampaignService({
    preflight: {
      campaigns: { getForDispatch: async () => ({ id: "campaign-1", organizationId: "org-1", senderId: "sender-1", state: "DRAFT", approved: true, approvalThreshold: 1000, message: { kind: "text", body: "Hello" } }) },
      recipients: { list: async () => [{ recipientSnapshotId: "snapshot-1", recipientId: "contact-1", phoneE164: "+628120000001" }] },
      consent: { check: async () => ({ eligible: true }) },
    },
    dispatch: {
      eligibility: { isSuppressed: async () => false },
      queue: { enqueue: async (job) => { jobs.push(job); } },
      audit: { record: async () => {} },
    },
  });
  return { service, jobs };
}

describe("CampaignService", () => {
  it("authorizes, validates, and dispatches through the application seam", async () => {
    const { service, jobs } = createService();

    await expect(service.dispatchCampaign(manager, "campaign-1")).resolves.toEqual({ campaignId: "campaign-1", queued: 1, suppressed: 0 });
    expect(jobs).toHaveLength(1);
  });

  it("rejects a campaign from another organization", async () => {
    const { service } = createService();
    await expect(service.dispatchCampaign({ ...manager, organizationId: "org-2" }, "campaign-1")).rejects.toThrow("authorized organization");
  });

  it("rejects callers without dispatch permission", async () => {
    const { service } = createService();
    await expect(service.dispatchCampaign({ ...manager, roles: ["ANALYST"] }, "campaign-1")).rejects.toThrow("Permission denied");
  });
});
