import type { CampaignState } from "../domain/types.js";
import type { AuditWriter } from "../../../platform/audit.js";
import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";

const allowedTransitions: Record<CampaignState, readonly CampaignState[]> = {
  DRAFT: ["SCHEDULED", "QUEUED", "CANCELLED"],
  SCHEDULED: ["QUEUED", "PAUSED", "CANCELLED"],
  QUEUED: ["RUNNING", "COMPLETED", "PAUSED", "CANCELLED", "FAILED"],
  RUNNING: ["COMPLETED", "PAUSED", "CANCELLED", "FAILED"],
  PAUSED: ["SCHEDULED", "QUEUED", "RUNNING", "CANCELLED"],
  CANCELLED: [],
  COMPLETED: [],
  FAILED: ["QUEUED", "CANCELLED"],
};

export type CampaignStateRecord = {
  id: string;
  organizationId: string;
  state: CampaignState;
  scheduledAt?: Date | null;
  /** Zero until every recipient job of a start has been queued. */
  queuedRecipientCount?: number;
};

export interface CampaignStateStore {
  get(campaignId: string): Promise<CampaignStateRecord | null>;
  transition(campaignId: string, from: CampaignState, to: CampaignState): Promise<void>;
  startAfterDispatch?(campaignId: string, queuedRecipientCount: number): Promise<CampaignState | null>;
  approve?(campaignId: string, organizationId: string): Promise<boolean>;
  schedule?(campaignId: string, organizationId: string, scheduledAt: Date): Promise<boolean>;
}

export class CampaignControlError extends Error {
  constructor(readonly code: "CAMPAIGN_NOT_FOUND" | "INVALID_CAMPAIGN_TRANSITION", message: string) {
    super(message);
    this.name = "CampaignControlError";
  }
}

export class CampaignControls {
  constructor(private readonly store: CampaignStateStore, private readonly audit: AuditWriter) {}

  async transition(campaignId: string, to: CampaignState, organizationId?: string): Promise<void> {
    const campaign = await this.store.get(campaignId);
    if (!campaign) throw new CampaignControlError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    if (organizationId && campaign.organizationId !== organizationId) {
      throw new CampaignControlError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    }
    if (campaign.state === to) return;
    if (!allowedTransitions[campaign.state].includes(to)) {
      throw new CampaignControlError("INVALID_CAMPAIGN_TRANSITION", `Cannot transition campaign from ${campaign.state} to ${to}.`);
    }
    await this.store.transition(campaignId, campaign.state, to);
    await this.audit.record({
      organizationId: campaign.organizationId,
      type: "campaign.state.changed",
      payload: { campaignId, from: campaign.state, to },
    });
  }

  async transitionAuthorized(context: AuthorizationContext, campaignId: string, to: CampaignState): Promise<void> {
    requirePermission(context, "campaign:write");
    await this.transition(campaignId, to, context.organizationId);
  }

  /**
   * A scheduled campaign paused before its start finished goes back to
   * SCHEDULED, because RUNNING without queued recipients would never complete.
   */
  async resumeAuthorized(context: AuthorizationContext, campaignId: string): Promise<CampaignState> {
    requirePermission(context, "campaign:write");
    const campaign = await this.store.get(campaignId);
    if (!campaign || campaign.organizationId !== context.organizationId) {
      throw new CampaignControlError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    }
    if (campaign.state !== "PAUSED") {
      throw new CampaignControlError("INVALID_CAMPAIGN_TRANSITION", `Cannot resume campaign from ${campaign.state}.`);
    }
    const target: CampaignState = campaign.scheduledAt && campaign.queuedRecipientCount === 0 ? "SCHEDULED" : "RUNNING";
    await this.transition(campaignId, target, context.organizationId);
    return target;
  }

  async approveAuthorized(context: AuthorizationContext, campaignId: string): Promise<void> {
    requirePermission(context, "admin:write");
    const campaign = await this.store.get(campaignId);
    if (!campaign || campaign.organizationId !== context.organizationId) {
      throw new CampaignControlError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    }
    if (!this.store.approve) throw new Error("Campaign approval is unavailable.");
    const changed = await this.store.approve(campaignId, context.organizationId);
    if (changed) {
      await this.audit.record({
        organizationId: context.organizationId,
        type: "campaign.approved",
        payload: { campaignId, approvedBy: context.userId },
      });
    }
  }

  async scheduleAuthorized(context: AuthorizationContext, campaignId: string, scheduledAt: Date, now = new Date()): Promise<void> {
    requirePermission(context, "campaign:write");
    if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt <= now) {
      throw new Error("Campaign schedule time must be in the future.");
    }
    const campaign = await this.store.get(campaignId);
    if (!campaign || campaign.organizationId !== context.organizationId) {
      throw new CampaignControlError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    }
    if (campaign.state !== "DRAFT") {
      throw new CampaignControlError("INVALID_CAMPAIGN_TRANSITION", `Cannot schedule campaign from ${campaign.state}.`);
    }
    if (!this.store.schedule) throw new Error("Campaign scheduling is unavailable.");
    if (!(await this.store.schedule(campaignId, context.organizationId, scheduledAt))) {
      throw new Error("Campaign state changed concurrently; reload and retry.");
    }
    await this.audit.record({
      organizationId: context.organizationId,
      type: "campaign.scheduled",
      payload: { campaignId, scheduledAt: scheduledAt.toISOString(), scheduledBy: context.userId },
    });
  }

  async startAfterDispatch(campaignId: string, organizationId: string, queuedRecipientCount: number): Promise<void> {
    const campaign = await this.store.get(campaignId);
    if (!campaign || campaign.organizationId !== organizationId) {
      throw new CampaignControlError("CAMPAIGN_NOT_FOUND", "Campaign was not found.");
    }
    if (campaign.state !== "QUEUED") return;
    const target: CampaignState = queuedRecipientCount === 0 ? "COMPLETED" : "RUNNING";
    if (this.store.startAfterDispatch) {
      const started = await this.store.startAfterDispatch(campaignId, queuedRecipientCount);
      if (!started) {
        const latest = await this.store.get(campaignId);
        if (latest?.organizationId === organizationId && (latest.state === "PAUSED" || latest.state === "CANCELLED")) return;
        throw new Error("Campaign state changed concurrently; reload and retry.");
      }
      await this.audit.record({
        organizationId,
        type: "campaign.state.changed",
        payload: { campaignId, from: "QUEUED", to: started, queuedRecipientCount },
      });
      return;
    }
    try {
      await this.store.transition(campaignId, "QUEUED", target);
    } catch (error) {
      const latest = await this.store.get(campaignId);
      if (latest?.organizationId === organizationId && (latest.state === "PAUSED" || latest.state === "CANCELLED")) return;
      throw error;
    }
    await this.audit.record({
      organizationId,
      type: "campaign.state.changed",
      payload: { campaignId, from: "QUEUED", to: target, queuedRecipientCount },
    });
  }
}
