import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { CampaignDispatch, type CampaignDispatchDependencies } from "../../messaging/application/campaign-dispatch.js";
import type { DispatchResult } from "../../messaging/domain/types.js";
import { CampaignPreflight, type CampaignPreflightDependencies } from "./campaign-preflight.js";
import { CampaignControls, type CampaignStateStore } from "./campaign-controls.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type { CampaignState, ValidatedCampaign } from "../domain/types.js";
import { CampaignAuthoringService, type CampaignDraftInput, type CampaignDraftRepository, type RecipientPreview, type RecipientPreviewInput } from "./campaign-authoring.js";
import type { TemplateDispatchValidator } from "../../templates/application/template-catalog.js";

export type CampaignServiceDependencies = {
  preflight: CampaignPreflightDependencies;
  dispatch: CampaignDispatchDependencies;
  controls?: { store: CampaignStateStore; audit: AuditWriter };
  authoring?: { repository: CampaignDraftRepository; audit: AuditWriter; approvalThreshold?: number; activeSenderId?: string; templates?: TemplateDispatchValidator };
};

export class CampaignService {
  private readonly preflight: CampaignPreflight;
  private readonly dispatch: CampaignDispatch;
  private readonly controls?: CampaignControls;
  private readonly authoring?: CampaignAuthoringService;

  constructor(dependencies: CampaignServiceDependencies) {
    this.preflight = new CampaignPreflight(dependencies.preflight);
    this.dispatch = new CampaignDispatch(dependencies.dispatch);
    if (dependencies.controls) this.controls = new CampaignControls(dependencies.controls.store, dependencies.controls.audit);
    if (dependencies.authoring) this.authoring = new CampaignAuthoringService(
      dependencies.authoring.repository,
      dependencies.authoring.audit,
      dependencies.authoring.approvalThreshold,
      dependencies.authoring.activeSenderId,
      dependencies.authoring.templates,
    );
  }

  async dispatchCampaign(context: AuthorizationContext, campaignId: string): Promise<DispatchResult> {
    requirePermission(context, "campaign:dispatch");
    const command = await this.preflight.validate(campaignId);
    if (command.organizationId !== context.organizationId) {
      throw new Error("Campaign does not belong to the authorized organization.");
    }
    if (this.controls) await this.controls.transition(campaignId, "QUEUED", context.organizationId);
    return this.queueRecipients(command);
  }

  /** Starts a campaign the scheduler has already claimed as QUEUED; no user is involved. */
  async startClaimed(campaignId: string, organizationId: string): Promise<DispatchResult> {
    const command = await this.preflight.validate(campaignId);
    if (command.organizationId !== organizationId) {
      throw new Error("Campaign does not belong to the claimed organization.");
    }
    return this.queueRecipients(command);
  }

  private async queueRecipients(command: ValidatedCampaign): Promise<DispatchResult> {
    const result = await this.dispatch.dispatch(command);
    if (this.controls) await this.controls.startAfterDispatch(command.campaignId, command.organizationId, result.queued);
    return result;
  }

  async transitionCampaign(context: AuthorizationContext, campaignId: string, state: CampaignState): Promise<void> {
    if (!this.controls) throw new Error("Campaign controls are unavailable.");
    await this.controls.transitionAuthorized(context, campaignId, state);
  }

  async resumeCampaign(context: AuthorizationContext, campaignId: string): Promise<CampaignState> {
    if (!this.controls) throw new Error("Campaign controls are unavailable.");
    return this.controls.resumeAuthorized(context, campaignId);
  }

  async approveCampaign(context: AuthorizationContext, campaignId: string): Promise<void> {
    if (!this.controls) throw new Error("Campaign controls are unavailable.");
    await this.controls.approveAuthorized(context, campaignId);
  }

  async scheduleCampaign(context: AuthorizationContext, campaignId: string, scheduledAt: Date): Promise<void> {
    if (!this.controls) throw new Error("Campaign controls are unavailable.");
    await this.controls.scheduleAuthorized(context, campaignId, scheduledAt);
  }

  async createDraft(context: AuthorizationContext, input: CampaignDraftInput) {
    if (!this.authoring) throw new Error("Campaign authoring is unavailable.");
    return this.authoring.createDraft(context, input);
  }

  async previewRecipients(context: AuthorizationContext, input: RecipientPreviewInput): Promise<RecipientPreview> {
    if (!this.authoring) throw new Error("Campaign authoring is unavailable.");
    return this.authoring.previewRecipients(context, input);
  }

  async updateDraft(context: AuthorizationContext, campaignId: string, input: CampaignDraftInput) {
    if (!this.authoring) throw new Error("Campaign authoring is unavailable.");
    return this.authoring.updateDraft(context, campaignId, input);
  }
}
