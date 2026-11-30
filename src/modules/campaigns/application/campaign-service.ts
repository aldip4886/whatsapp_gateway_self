import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { CampaignDispatch, type CampaignDispatchDependencies } from "../../messaging/application/campaign-dispatch.js";
import type { DispatchResult } from "../../messaging/domain/types.js";
import { CampaignPreflight, type CampaignPreflightDependencies } from "./campaign-preflight.js";

export type CampaignServiceDependencies = {
  preflight: CampaignPreflightDependencies;
  dispatch: CampaignDispatchDependencies;
};

export class CampaignService {
  private readonly preflight: CampaignPreflight;
  private readonly dispatch: CampaignDispatch;

  constructor(dependencies: CampaignServiceDependencies) {
    this.preflight = new CampaignPreflight(dependencies.preflight);
    this.dispatch = new CampaignDispatch(dependencies.dispatch);
  }

  async dispatchCampaign(context: AuthorizationContext, campaignId: string): Promise<DispatchResult> {
    requirePermission(context, "campaign:dispatch");
    const command = await this.preflight.validate(campaignId);
    if (command.organizationId !== context.organizationId) {
      throw new Error("Campaign does not belong to the authorized organization.");
    }
    return this.dispatch.dispatch(command);
  }
}
