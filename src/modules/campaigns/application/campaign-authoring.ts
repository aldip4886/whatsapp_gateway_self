import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import { assertVariablesValid, fixedMessage, listColumns, personalize, type CampaignMessage } from "../domain/personalization.js";
import type { ApprovedTemplate } from "../../templates/domain/types.js";
import { renderTemplatePreview } from "../../templates/application/template-preview.js";
import type { TemplateDispatchValidator } from "../../templates/application/template-catalog.js";

export type CampaignAudienceInput = {
  contactIds?: readonly string[];
  tagIds?: readonly string[];
  groupIds?: readonly string[];
  segmentIds?: readonly string[];
  /** One participant list. */
  listIds?: readonly string[];
};

export type CampaignDraftInput = CampaignAudienceInput & {
  name: string;
  senderId: string;
  message: CampaignMessage;
};

export type RecipientPreviewInput = CampaignAudienceInput & { message: CampaignMessage };

export type RecipientPreview = {
  recipientCount: number;
  /** Contacts without a value or fallback; a draft is refused while this is above zero. */
  missingCount: number;
  /** Contacts without consent or opted out; dispatch skips them. */
  ineligibleCount: number;
  samples: ReadonlyArray<{ name: string | null; rendered: string }>;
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
  updateDraft?(campaignId: string, input: CampaignDraftInput & { organizationId: string; approvalThreshold: number }): Promise<CampaignDraft>;
  /** Contacts of an audience with the values personalization needs and their current consent. */
  listAudience?(input: CampaignAudienceInput & { organizationId: string; senderId: string; columns: readonly string[] }): Promise<ReadonlyArray<{ name: string | null; values?: Readonly<Record<string, string>>; eligible: boolean }>>;
}

const NAMED_SAMPLES = 2;
/** Stands in for a contact name while the template itself is checked. */
const SAMPLE_NAME = "Contact";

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
    const draftInput = await this.prepareDraftInput(context, input);
    const draft = await this.repository.createDraft(draftInput);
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

  async updateDraft(context: AuthorizationContext, campaignId: string, input: CampaignDraftInput): Promise<CampaignDraft> {
    requirePermission(context, "campaign:write");
    if (!this.repository.updateDraft) throw new Error("Campaign draft updates are unavailable.");
    const draft = await this.repository.updateDraft(campaignId, await this.prepareDraftInput(context, input));
    await this.audit.record({
      organizationId: draft.organizationId,
      type: "campaign.draft.updated",
      payload: { campaignId: draft.id, senderId: draft.senderId, recipientCount: draft.recipientCount },
    });
    await this.audit.record({
      organizationId: draft.organizationId,
      type: "campaign.audience.snapshotted",
      payload: { campaignId: draft.id, recipientCount: draft.recipientCount },
    });
    return draft;
  }

  /** Renders the template for a few real recipients, starting with one that needs the fallback. */
  async previewRecipients(context: AuthorizationContext, input: RecipientPreviewInput): Promise<RecipientPreview> {
    requirePermission(context, "campaign:write");
    requirePermission(context, "contact:read");
    if (!this.repository.listAudience) throw new Error("Campaign recipient preview is unavailable.");
    if (!this.activeSenderId) throw new Error("An active WhatsApp sender is not configured.");
    if (input.message.kind !== "template") throw new Error("Recipient preview needs a template message.");
    const { body } = await this.validateTemplate(context, input.message);
    if (body === undefined) throw new Error("Template has no stored body to preview; synchronize it from the provider first.");
    validateAudience(input);

    const contacts = await this.repository.listAudience({
      ...input,
      organizationId: context.organizationId,
      senderId: this.activeSenderId,
      columns: listColumns(input.message),
    });
    const fixed = fixedMessage(input.message);
    const shared = fixed.kind === "template" ? fixed.variables : {};
    const samples = [
      ...contacts.filter(({ name }) => !name?.trim()).slice(0, 1),
      ...contacts.filter(({ name }) => name?.trim()).slice(0, NAMED_SAMPLES),
    ];
    return {
      recipientCount: contacts.length,
      missingCount: contacts.filter((contact) => personalize(input.message, contact).missing.length > 0).length,
      ineligibleCount: contacts.filter(({ eligible }) => !eligible).length,
      samples: samples.map((contact) => ({
        name: contact.name,
        rendered: renderTemplatePreview(body, { ...shared, ...personalize(input.message, contact).variables }).rendered,
      })),
    };
  }

  private async validateTemplate(
    context: AuthorizationContext,
    message: Extract<CampaignMessage, { kind: "template" }>,
  ): Promise<ApprovedTemplate> {
    if (!this.templates) throw new Error("Template catalog is unavailable.");
    assertVariablesValid(message);
    const sample = personalize(message, {});
    const fixed = fixedMessage(message);
    const template = await this.templates.validateForDispatch({
      organizationId: context.organizationId,
      templateId: message.templateId,
      language: message.language,
      variables: {
        ...(fixed.kind === "template" ? fixed.variables : {}),
        ...sample.variables,
        ...Object.fromEntries(sample.missing.map((key) => [key, SAMPLE_NAME])),
      },
    });
    if (template.language !== message.language) {
      throw new Error("Campaign template language does not match the approved template.");
    }
    return template;
  }

  private async prepareDraftInput(context: AuthorizationContext, input: CampaignDraftInput): Promise<CampaignDraftInput & { organizationId: string; approvalThreshold: number }> {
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
    let message = input.message;
    if (input.message.kind === "template") {
      const template = await this.validateTemplate(context, input.message);
      const { parameterFormat: _clientFormat, ...templateMessage } = input.message;
      message = template.parameterFormat === "NAMED" ? { ...templateMessage, parameterFormat: "NAMED" } : templateMessage;
    }
    validateAudience(input);

    return {
      ...input,
      message,
      name,
      organizationId: context.organizationId,
      approvalThreshold: this.approvalThreshold,
    };
  }
}

function validateAudience(input: RecipientPreviewInput): void {
  const contactIds = input.contactIds ?? [];
  const tagIds = input.tagIds ?? [];
  const groupIds = input.groupIds ?? [];
  const segmentIds = input.segmentIds ?? [];
  const listIds = input.listIds ?? [];
  if ([contactIds, tagIds, groupIds, segmentIds, listIds].filter((ids) => ids.length > 0).length !== 1) {
    throw new Error("Campaign audience must select contacts, tags, groups, segments, or a participant list.");
  }
  if (listIds.length > 1) throw new Error("Campaign audience can use only one participant list.");
  if (listIds.some((id) => !isUuid(id))) throw new Error("Participant list ID must be a UUID.");
  if (listIds.length === 0 && listColumns(input.message).length > 0) {
    throw new Error("Template variables from a column need a participant list as the audience.");
  }
  if (contactIds.length > 10_000) {
    throw new Error("Campaign audience must contain between 1 and 10,000 contacts.");
  }
  if (tagIds.length > 100) throw new Error("Campaign audience can select at most 100 tags.");
  if (groupIds.length > 100) throw new Error("Campaign audience can select at most 100 groups.");
  if (segmentIds.length > 100) throw new Error("Campaign audience can select at most 100 segments.");
  if (new Set(contactIds).size !== contactIds.length) throw new Error("Campaign audience contains duplicate contacts.");
  if (new Set(tagIds).size !== tagIds.length) throw new Error("Campaign audience contains duplicate tags.");
  if (new Set(groupIds).size !== groupIds.length) throw new Error("Campaign audience contains duplicate groups.");
  if (new Set(segmentIds).size !== segmentIds.length) throw new Error("Campaign audience contains duplicate segments.");
  if (contactIds.some((id) => !isUuid(id))) throw new Error("Contact IDs must be UUIDs.");
  if (tagIds.some((id) => !isUuid(id))) throw new Error("Tag IDs must be UUIDs.");
  if (groupIds.some((id) => !isUuid(id))) throw new Error("Group IDs must be UUIDs.");
  if (segmentIds.some((id) => !isUuid(id))) throw new Error("Segment IDs must be UUIDs.");
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}
