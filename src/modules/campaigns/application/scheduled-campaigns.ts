import type { AuditWriter } from "../../../platform/audit.js";
import type { DispatchResult } from "../../messaging/domain/types.js";
import { CampaignPreflightError } from "./campaign-preflight.js";

/** A start that has not finished after this long is treated as interrupted by a crash or outage. */
const INTERRUPTED_START_MS = 5 * 60_000;

/** `recovered` marks a campaign whose earlier start was interrupted after it left SCHEDULED. */
export type ClaimedCampaign = { id: string; organizationId: string; recovered: boolean };

export interface ScheduledCampaignStore {
  /** Moves one due campaign to QUEUED for this caller only, or returns null when none is left. */
  claimNext(input: { now: Date; interruptedBefore: Date }): Promise<ClaimedCampaign | null>;
  /** Moves a QUEUED campaign to FAILED; false when its state changed meanwhile. */
  fail(campaignId: string, reason: string): Promise<boolean>;
}

export type ScheduledCampaignRunnerDependencies = {
  store: ScheduledCampaignStore;
  campaigns: { startClaimed(campaignId: string, organizationId: string): Promise<DispatchResult> };
  audit: AuditWriter;
  onError: (campaignId: string, error: unknown) => void;
  now?: () => Date;
};

/**
 * Starts campaigns whose scheduled time has passed. Repeating an interrupted
 * start is safe because recipient jobs are idempotent.
 */
export class ScheduledCampaignRunner {
  constructor(private readonly dependencies: ScheduledCampaignRunnerDependencies) {}

  /** Returns the number of campaigns claimed. */
  async runDue(): Promise<number> {
    const now = this.dependencies.now?.() ?? new Date();
    const window = { now, interruptedBefore: new Date(now.getTime() - INTERRUPTED_START_MS) };
    let claimedCount = 0;
    for (;;) {
      const campaign = await this.dependencies.store.claimNext(window);
      if (!campaign) return claimedCount;
      claimedCount += 1;
      await this.start(campaign);
    }
  }

  private async start(campaign: ClaimedCampaign): Promise<void> {
    try {
      if (!campaign.recovered) {
        await this.audit(campaign, { from: "SCHEDULED", to: "QUEUED", trigger: "schedule" });
      }
      await this.dependencies.campaigns.startClaimed(campaign.id, campaign.organizationId);
    } catch (error) {
      if (!(error instanceof CampaignPreflightError)) {
        // The campaign stays QUEUED and is claimed again as an interrupted start.
        this.dependencies.onError(campaign.id, error);
        return;
      }
      if (await this.dependencies.store.fail(campaign.id, error.message)) {
        await this.audit(campaign, { from: "QUEUED", to: "FAILED", code: error.code, reason: error.message });
      }
    }
  }

  private audit(campaign: ClaimedCampaign, change: Record<string, unknown>): Promise<void> {
    return this.dependencies.audit.record({
      organizationId: campaign.organizationId,
      type: "campaign.state.changed",
      payload: { campaignId: campaign.id, ...change },
    });
  }
}
