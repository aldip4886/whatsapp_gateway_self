import { describe, expect, it, vi } from "vitest";
import { CampaignPreflightError } from "../../src/modules/campaigns/application/campaign-preflight.js";
import { ScheduledCampaignRunner, type ClaimedCampaign } from "../../src/modules/campaigns/application/scheduled-campaigns.js";

const now = new Date("2026-12-17T03:00:00.000Z");
const claimed = (id: string, recovered = false): ClaimedCampaign => ({ id, organizationId: "org-1", recovered });

function createHarness(due: ClaimedCampaign[]) {
  const queue = [...due];
  const audits: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const store = {
    claimNext: vi.fn(async () => queue.shift() ?? null),
    fail: vi.fn(async () => true),
  };
  const campaigns = { startClaimed: vi.fn(async (campaignId: string) => ({ campaignId, queued: 2, suppressed: 1 })) };
  const onError = vi.fn();
  const runner = new ScheduledCampaignRunner({
    store,
    campaigns,
    audit: { record: async (event) => { audits.push(event); } },
    onError,
    now: () => now,
  });
  return { runner, store, campaigns, audits, onError };
}

describe("ScheduledCampaignRunner", () => {
  it("starts every due campaign and audits the automatic start", async () => {
    const { runner, campaigns, audits } = createHarness([claimed("campaign-1"), claimed("campaign-2")]);

    await expect(runner.runDue()).resolves.toBe(2);

    expect(campaigns.startClaimed.mock.calls).toEqual([["campaign-1", "org-1"], ["campaign-2", "org-1"]]);
    expect(audits[0]).toMatchObject({ type: "campaign.state.changed", payload: { campaignId: "campaign-1", from: "SCHEDULED", to: "QUEUED", trigger: "schedule" } });
  });

  it("claims with the current time and a cutoff for starts interrupted by a crash", async () => {
    const { runner, store } = createHarness([]);

    await expect(runner.runDue()).resolves.toBe(0);

    expect(store.claimNext).toHaveBeenCalledWith({ now, interruptedBefore: new Date("2026-12-17T02:55:00.000Z") });
  });

  it("finishes an interrupted start without auditing a second state change", async () => {
    const { runner, campaigns, audits } = createHarness([claimed("campaign-1", true)]);

    await runner.runDue();

    expect(campaigns.startClaimed).toHaveBeenCalledOnce();
    expect(audits).toEqual([]);
  });

  it("fails a campaign that does not pass preflight with a visible reason", async () => {
    const { runner, store, campaigns, audits } = createHarness([claimed("campaign-1"), claimed("campaign-2")]);
    campaigns.startClaimed.mockRejectedValueOnce(new CampaignPreflightError("CAMPAIGN_TEMPLATE_INVALID", "Template is not approved for sending."));

    await runner.runDue();

    expect(store.fail).toHaveBeenCalledWith("campaign-1", "Template is not approved for sending.");
    expect(audits).toContainEqual(expect.objectContaining({
      payload: { campaignId: "campaign-1", from: "QUEUED", to: "FAILED", code: "CAMPAIGN_TEMPLATE_INVALID", reason: "Template is not approved for sending." },
    }));
    expect(campaigns.startClaimed).toHaveBeenCalledTimes(2);
  });

  it("does not report a failure when the campaign was cancelled meanwhile", async () => {
    const { runner, store, campaigns, audits } = createHarness([claimed("campaign-1")]);
    campaigns.startClaimed.mockRejectedValueOnce(new CampaignPreflightError("CAMPAIGN_NOT_DISPATCHABLE", "Campaign cannot be dispatched from state CANCELLED."));
    store.fail.mockResolvedValueOnce(false);

    await runner.runDue();

    expect(audits).not.toContainEqual(expect.objectContaining({ payload: expect.objectContaining({ to: "FAILED" }) }));
  });

  it("leaves a campaign for recovery after an infrastructure error and continues with the next", async () => {
    const { runner, store, campaigns, onError } = createHarness([claimed("campaign-1"), claimed("campaign-2")]);
    const outage = new Error("redis unavailable");
    campaigns.startClaimed.mockRejectedValueOnce(outage);

    await runner.runDue();

    expect(store.fail).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("campaign-1", outage);
    expect(campaigns.startClaimed).toHaveBeenCalledTimes(2);
  });
});
