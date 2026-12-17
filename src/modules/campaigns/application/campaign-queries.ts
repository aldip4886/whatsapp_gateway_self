import { can, requirePermission, type AuthorizationContext, type Permission } from "../../../platform/auth/rbac.js";
import { CAMPAIGN_STATES, type CampaignDetail, type CampaignQueryRepository, type CampaignState } from "../domain/types.js";

function isCampaignState(value: string): value is CampaignState {
  return (CAMPAIGN_STATES as readonly string[]).includes(value);
}

export type CampaignAction = "edit" | "send" | "schedule" | "approve" | "pause" | "resume" | "cancel" | "report";

export type CampaignView = CampaignDetail & {
  /** Above the recipient threshold and not yet approved, so it cannot start. */
  needsApproval: boolean;
  /** What this user can do with the campaign in its current state. */
  actions: readonly CampaignAction[];
};

const STATE_ACTIONS: Readonly<Record<CampaignState, readonly CampaignAction[]>> = {
  DRAFT: ["edit", "send", "schedule", "approve", "cancel"],
  SCHEDULED: ["send", "approve", "pause", "cancel"],
  QUEUED: ["pause", "cancel"],
  RUNNING: ["pause", "cancel"],
  PAUSED: ["resume", "cancel"],
  CANCELLED: [],
  COMPLETED: [],
  FAILED: [],
};

const ACTION_PERMISSIONS: Readonly<Record<CampaignAction, Permission>> = {
  edit: "campaign:write",
  send: "campaign:dispatch",
  schedule: "campaign:write",
  approve: "admin:write",
  pause: "campaign:write",
  resume: "campaign:write",
  cancel: "campaign:write",
  report: "analytics:read",
};

function campaignView(context: AuthorizationContext, campaign: CampaignDetail): CampaignView {
  const needsApproval = STATE_ACTIONS[campaign.state].includes("approve") && !campaign.approved && campaign.recipientCount > campaign.approvalThreshold;
  const actions = [...STATE_ACTIONS[campaign.state], "report" as const].filter((action) => {
    if (!can(context, ACTION_PERMISSIONS[action])) return false;
    if (action === "approve") return needsApproval;
    return !(needsApproval && (action === "send" || action === "schedule"));
  });
  return { ...campaign, needsApproval, actions };
}

/** Read-only campaign views for the operator UI. */
export class CampaignQueryService {
  constructor(private readonly repository: CampaignQueryRepository) {}

  async list(context: AuthorizationContext, input: { state?: string }): Promise<readonly CampaignDetail[]> {
    requirePermission(context, "campaign:read");
    if (input.state !== undefined && !isCampaignState(input.state)) throw new Error("Invalid campaign state filter.");
    return this.repository.list(context.organizationId, input.state);
  }

  async get(context: AuthorizationContext, campaignId: string): Promise<CampaignView> {
    requirePermission(context, "campaign:read");
    const campaign = await this.repository.get(context.organizationId, campaignId);
    if (!campaign) throw new Error("Campaign was not found in the authorized organization.");
    return campaignView(context, campaign);
  }
}
