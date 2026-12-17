import type { CatalogTemplate } from "./template-catalog-api.js";

export type AudienceSource = "contacts" | "tags" | "groups" | "segments" | "lists";
export type MessageKind = "text" | "template" | "media";
export type MediaType = "image" | "document" | "video";

/** Filled from each recipient's contact data when the draft is saved. */
export type ContactVariable = { field: "name"; fallback?: string } | { field: "column"; column: string; fallback?: string };
export type TemplateVariable = string | ContactVariable;

export type CampaignMessagePayload =
  | { kind: "text"; body: string }
  | { kind: "template"; templateId: string; language: string; variables: Record<string, TemplateVariable> }
  | { kind: "media"; mediaType: MediaType; url: string; caption?: string; fileName?: string };

export type AudiencePayload = { contactIds: string[] } | { tagIds: string[] } | { groupIds: string[] } | { segmentIds: string[] } | { listIds: string[] };

export type CampaignDraftPayload = {
  name: string;
  senderId: string;
  message: CampaignMessagePayload;
} & AudiencePayload;

export type RecipientPreviewPayload = { message: CampaignMessagePayload } & AudiencePayload;

/** A campaign as GET /api/v1/campaigns/:id returns it (dates as ISO strings). */
export type CampaignDetailView = {
  id: string;
  name: string;
  state: string;
  approved: boolean;
  recipientCount: number;
  updatedAt: string;
  scheduledAt?: string;
  failureReason?: string;
  senderId: string;
  approvalThreshold: number;
  message: CampaignMessagePayload & { parameterFormat?: string };
  audience: { source: AudienceSource; ids: string[] } | null;
};

export type CampaignForm = {
  name: string;
  senderId: string;
  messageKind: MessageKind;
  text: string;
  templateId: string;
  templateLanguage: string;
  variables: Record<string, TemplateVariable>;
  mediaType: MediaType;
  mediaUrl: string;
  caption: string;
  fileName: string;
  audienceSource: AudienceSource;
  /** Selected tag, group, or segment IDs, or the one participant list. */
  audienceIds: string[];
  /** Contact IDs, separated by commas, spaces, or new lines. */
  contactIdsText: string;
};

export type FormResult<T> = { ok: true; payload: T } | { ok: false; error: string };

export function emptyCampaignForm(): CampaignForm {
  return {
    name: "",
    senderId: "",
    messageKind: "text",
    text: "",
    templateId: "",
    templateLanguage: "",
    variables: {},
    mediaType: "image",
    mediaUrl: "",
    caption: "",
    fileName: "",
    audienceSource: "tags",
    audienceIds: [],
    contactIdsText: "",
  };
}

/** Selects a catalog template and keeps values only for that template's variable keys. */
export function withTemplate(form: CampaignForm, template: Pick<CatalogTemplate, "providerTemplateId" | "language" | "variables">): CampaignForm {
  return {
    ...form,
    templateId: template.providerTemplateId,
    templateLanguage: template.language,
    variables: Object.fromEntries(template.variables.map((key) => [key, form.variables[key] ?? ""])),
  };
}

/**
 * Variable keys in the order the catalog declares them (header, body, buttons).
 * Stored drafts come back as JSON objects whose key order is not preserved, so
 * the catalog is the source of truth; unknown templates fall back to sorted keys.
 */
export function orderedVariableKeys(form: Pick<CampaignForm, "templateId" | "templateLanguage" | "variables">, templates: readonly Pick<CatalogTemplate, "providerTemplateId" | "language" | "variables">[]): string[] {
  const keys = Object.keys(form.variables);
  const template = templates.find((item) => item.providerTemplateId === form.templateId && item.language === form.templateLanguage);
  const declared = template ? template.variables.filter((key) => keys.includes(key)) : [];
  const rest = keys.filter((key) => !declared.includes(key)).sort();
  return [...declared, ...rest];
}

/** Fills the sender for a new draft when the organization has exactly one active sender. */
export function withDefaultSender(form: CampaignForm, senders: readonly { id: string }[]): CampaignForm {
  if (form.senderId || senders.length !== 1) return form;
  return { ...form, senderId: senders[0]!.id };
}

export function describeVariableKey(key: string): string {
  const button = /^button\.(\d+)$/.exec(key);
  if (button) return `Tombol #${Number(button[1]) + 1} (akhiran URL)`;
  if (key === "header.image") return "Header gambar (URL HTTPS)";
  if (key === "header.video") return "Header video (URL HTTPS)";
  if (key === "header.document") return "Header dokumen (URL HTTPS)";
  if (key.startsWith("header.")) return `Header {{${key.slice("header.".length)}}}`;
  return `Body {{${key}}}`;
}

/** Meta accepts free text in the body and text headers; media headers and URL buttons need fixed values. */
export function acceptsContactName(key: string): boolean {
  return !/^button\.\d+$/.test(key) && !["header.image", "header.video", "header.document"].includes(key);
}

function variablePayload(value: TemplateVariable): TemplateVariable {
  if (typeof value === "string") return value;
  const fallback = value.fallback?.trim();
  const { fallback: _blank, ...source } = value;
  return fallback ? { ...source, fallback } : source;
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function messageFromForm(form: CampaignForm): FormResult<CampaignMessagePayload> {
  if (form.messageKind === "text") {
    return form.text.trim() ? { ok: true, payload: { kind: "text", body: form.text } } : { ok: false, error: "Isi pesan teks wajib diisi." };
  }
  if (form.messageKind === "template") {
    if (!form.templateId || !form.templateLanguage) return { ok: false, error: "Pilih template." };
    if (Object.values(form.variables).some((value) => typeof value === "string" && !value.trim())) return { ok: false, error: "Isi semua variabel template." };
    return { ok: true, payload: { kind: "template", templateId: form.templateId, language: form.templateLanguage, variables: Object.fromEntries(Object.entries(form.variables).map(([key, value]) => [key, variablePayload(value)])) } };
  }
  if (!isHttpsUrl(form.mediaUrl.trim())) return { ok: false, error: "URL media harus HTTPS." };
  return {
    ok: true,
    payload: {
      kind: "media",
      mediaType: form.mediaType,
      url: form.mediaUrl.trim(),
      ...(form.caption.trim() ? { caption: form.caption.trim() } : {}),
      ...(form.mediaType === "document" && form.fileName.trim() ? { fileName: form.fileName.trim() } : {}),
    },
  };
}

function audienceFromForm(form: CampaignForm): FormResult<AudiencePayload> {
  const ids = form.audienceSource === "contacts"
    ? form.contactIdsText.split(/[\s,]+/).filter(Boolean)
    : form.audienceIds;
  if (ids.length === 0) return { ok: false, error: "Pilih minimal satu audiens." };
  const unique = [...new Set(ids)];
  switch (form.audienceSource) {
    case "contacts": return { ok: true, payload: { contactIds: unique } };
    case "tags": return { ok: true, payload: { tagIds: unique } };
    case "groups": return { ok: true, payload: { groupIds: unique } };
    case "segments": return { ok: true, payload: { segmentIds: unique } };
    case "lists": return { ok: true, payload: { listIds: unique } };
  }
}

/** The message and audience of an unsaved form, for previewing real recipients. */
export function recipientPreviewFromForm(form: CampaignForm): FormResult<RecipientPreviewPayload> {
  const message = messageFromForm(form);
  if (message.ok === false) return message;
  const audience = audienceFromForm(form);
  if (audience.ok === false) return audience;
  return { ok: true, payload: { message: message.payload, ...audience.payload } };
}

export function campaignPayloadFromForm(form: CampaignForm): FormResult<CampaignDraftPayload> {
  const name = form.name.trim();
  if (!name) return { ok: false, error: "Nama campaign wajib diisi." };
  const senderId = form.senderId.trim();
  if (!senderId) return { ok: false, error: "Pilih sender." };
  const message = messageFromForm(form);
  if (message.ok === false) return { ok: false, error: message.error };
  const audience = audienceFromForm(form);
  if (audience.ok === false) return { ok: false, error: audience.error };
  return { ok: true, payload: { name, senderId, message: message.payload, ...audience.payload } };
}

export function campaignFormFromDetail(detail: CampaignDetailView): CampaignForm {
  const form: CampaignForm = { ...emptyCampaignForm(), name: detail.name, senderId: detail.senderId, messageKind: detail.message.kind };
  const message = detail.message;
  const withMessage: CampaignForm = message.kind === "text"
    ? { ...form, text: message.body }
    : message.kind === "template"
      ? { ...form, templateId: message.templateId, templateLanguage: message.language, variables: { ...message.variables } }
      : { ...form, mediaType: message.mediaType, mediaUrl: message.url, caption: message.caption ?? "", fileName: message.fileName ?? "" };
  if (!detail.audience) return withMessage;
  return detail.audience.source === "contacts"
    ? { ...withMessage, audienceSource: "contacts", contactIdsText: detail.audience.ids.join("\n") }
    : { ...withMessage, audienceSource: detail.audience.source, audienceIds: [...detail.audience.ids] };
}
