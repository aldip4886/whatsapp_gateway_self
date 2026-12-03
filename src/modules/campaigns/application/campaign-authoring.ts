import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type { OutboundMessage } from "../../messaging/domain/types.js";
import type { TemplateDispatchValidator } from "../../templates/application/template-catalog.js";

export type CampaignDraftInput = {
  name: string;
  senderId: string;
  message: OutboundMessage;
  contactIds: readonly string[];
};

export type CampaignDraft = {
  id: string;
  organizationId: string;
  name: string;
  senderId: string;
  state: "DRAFT";
  recipientCount: number;
  approvalThreshold: number;
};

export interface CampaignDraftRepository {
  createDraft(input: CampaignDraftInput & { organizationId: string; approvalThreshold: number }): Promise<CampaignDraft>;
}

export class CampaignAuthoringService {
  constructor(
    private readonly repository: CampaignDraftRepository,
    private readonly audit: AuditWriter,
    private readonly approvalThreshold = 1_000,
    private readonly activeSenderId?: string,
    private readonly templates?: TemplateDispatchValidator,
  ) {}

  async createDraft(context: AuthorizationContext, input: CampaignDraftInput): Promise<CampaignDraft> {
    requirePermission(context, "campaign:write");
    const name = input.name.trim();
    if (!name || name.length > 120) throw new Error("Campaign name must be between 1 and 120 characters.");
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input.senderId)) throw new Error("Sender ID must be a UUID.");
    if (!this.activeSenderId) throw new Error("An active WhatsApp sender is not configured.");
    if (input.senderId !== this.activeSenderId) throw new Error("Campaign sender does not match the configured active sender.");
    if (input.message.kind === "text" && !input.message.body.trim()) {
      throw new Error("Draft campaigns require a non-empty text message.");
    }
    if (input.message.kind === "media") {
      let url: URL;
      try {
        url = new URL(input.message.url);
      } catch {
        throw new Error("HTTPS media URL must be valid.");
      }
      if (url.protocol !== "https:") throw new Error("HTTPS media URL must be valid.");
      if (input.message.caption?.trim() === "") throw new Error("Media caption cannot be blank when provided.");
      if (input.message.fileName?.trim() === "") throw new Error("Media file name cannot be blank when provided.");
    }
    if (input.message.kind === "template") {
      if (!this.templates) throw new Error("Template catalog is unavailable.");
      const template = await this.templates.validateForDispatch({
        organizationId: context.organizationId,
        templateId: input.message.templateId,
        variables: input.message.variables,
      });
      if (template.language !== input.message.language) {
        throw new Error("Campaign template language does not match the approved template.");
      }
    }
    if (input.contactIds.length === 0 || input.contactIds.length > 10_000) {
      throw new Error("Campaign audience must contain between 1 and 10,000 contacts.");
    }
    if (new Set(input.contactIds).size !== input.contactIds.length) throw new Error("Campaign audience contains duplicate contacts.");
    if (input.contactIds.some((id) => !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))) throw new Error("Contact IDs must be UUIDs.");

    const draft = await this.repository.createDraft({
      ...input,
      name,
      organizationId: context.organizationId,
      approvalThreshold: this.approvalThreshold,
    });
    await this.audit.record({
      organizationId: draft.organizationId,
      type: "campaign.draft.created",
      payload: { campaignId: draft.id, senderId: draft.senderId, recipientCount: draft.recipientCount },
    });
    await this.audit.record({
      organizationId: draft.organizationId,
      type: "campaign.audience.snapshotted",
      payload: { campaignId: draft.id, recipientCount: draft.recipientCount },
    });
    return draft;
  }
}
