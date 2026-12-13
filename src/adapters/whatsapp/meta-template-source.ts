import type {
  ProviderTemplate,
  SkippedProviderTemplate,
  TemplateCategory,
  TemplateSource,
  TemplateStatus,
} from "../../modules/templates/domain/types.js";
import { MetaCloudApiError } from "./meta-cloud-api.js";

type HttpTransport = (url: string, init: RequestInit) => Promise<Response>;

const GRAPH_ORIGIN = "https://graph.facebook.com";
const PAGE_SIZE = 100;
const MAX_PAGES = 50;
const TEMPLATE_FIELDS = "name,language,status,category,parameter_format,components";
const CATEGORIES: ReadonlySet<string> = new Set<TemplateCategory>(["AUTHENTICATION", "MARKETING", "UTILITY"]);
const STATUS_MAP: Readonly<Record<string, TemplateStatus>> = {
  APPROVED: "APPROVED",
  PENDING: "PENDING",
  IN_APPEAL: "PENDING",
  REJECTED: "REJECTED",
};
/** Buttons that need no send-time parameter when their URL is static. */
const STATIC_BUTTON_TYPES: ReadonlySet<string> = new Set(["QUICK_REPLY", "PHONE_NUMBER", "URL"]);
const VARIABLE_PATTERN = /\{\{\s*([^{}]*?)\s*\}\}/g;

class UnsupportedTemplate extends Error {}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function hasVariable(text: unknown): boolean {
  return typeof text === "string" && /\{\{.*?\}\}/.test(text);
}

function bodyVariables(text: unknown): readonly string[] {
  if (typeof text !== "string") return [];
  const names = new Set([...text.matchAll(VARIABLE_PATTERN)].map((match) => match[1]!));
  const positions = [...names].map(Number).sort((left, right) => left - right);
  if (positions.some((position, index) => !Number.isInteger(position) || position !== index + 1)) {
    throw new UnsupportedTemplate("Template body variables must be numbered from {{1}} without gaps.");
  }
  return positions.map(String);
}

function checkComponents(components: readonly Record<string, unknown>[]): void {
  for (const component of components) {
    if (component.type === "HEADER") {
      if (component.format !== undefined && component.format !== "TEXT") throw new UnsupportedTemplate("Media template headers are not supported.");
      if (hasVariable(component.text)) throw new UnsupportedTemplate("Template header variables are not supported.");
    }
    if (component.type === "BUTTONS") {
      const buttons = Array.isArray(component.buttons) ? component.buttons.map(asRecord) : [];
      if (buttons.some((button) => !button || !STATIC_BUTTON_TYPES.has(String(button.type)) || hasVariable(button.url))) {
        throw new UnsupportedTemplate("Template button parameters are not supported.");
      }
    }
  }
}

function toProviderTemplate(raw: Record<string, unknown>): ProviderTemplate {
  if (raw.parameter_format === "NAMED") throw new UnsupportedTemplate("Named template parameters are not supported.");
  const category = String(raw.category);
  if (!CATEGORIES.has(category)) throw new UnsupportedTemplate("Template category is not supported.");
  const components = (Array.isArray(raw.components) ? raw.components : []).map(asRecord).filter((item) => item !== undefined);
  checkComponents(components);
  const body = components.find((component) => component.type === "BODY");
  const name = raw.name as string;
  return {
    providerTemplateId: name,
    name,
    language: raw.language as string,
    category: category as TemplateCategory,
    // Any status Meta adds later is treated as not sendable until mapped.
    status: STATUS_MAP[String(raw.status)] ?? "PAUSED",
    variables: bodyVariables(body?.text),
    ...(typeof body?.text === "string" ? { body: body.text } : {}),
  };
}

function assertGraphUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Meta template paging URL is not a Graph API URL.");
  }
  if (parsed.origin !== GRAPH_ORIGIN) throw new Error("Meta template paging URL is not a Graph API URL.");
}

/** Reads message templates from a WhatsApp Business Account through the Graph API. */
export class MetaTemplateSource implements TemplateSource {
  constructor(
    private readonly options: {
      accessToken: string;
      apiVersion: string;
      businessAccountId: string;
      transport?: HttpTransport;
    },
  ) {}

  async listTemplates(): Promise<{ templates: readonly ProviderTemplate[]; skipped: readonly SkippedProviderTemplate[] }> {
    const templates: ProviderTemplate[] = [];
    const skipped: SkippedProviderTemplate[] = [];
    const firstPage = new URL(`${GRAPH_ORIGIN}/${this.options.apiVersion}/${encodeURIComponent(this.options.businessAccountId)}/message_templates`);
    firstPage.searchParams.set("fields", TEMPLATE_FIELDS);
    firstPage.searchParams.set("limit", String(PAGE_SIZE));
    let next: string | undefined = firstPage.toString();

    for (let pageCount = 0; next; pageCount += 1) {
      if (pageCount >= MAX_PAGES) throw new Error(`Meta template listing exceeded ${MAX_PAGES} pages.`);
      const page = await this.fetchPage(next);
      for (const item of page.data) {
        const raw = asRecord(item);
        if (!raw || typeof raw.name !== "string" || !raw.name || typeof raw.language !== "string" || !raw.language) continue;
        try {
          templates.push(toProviderTemplate(raw));
        } catch (error) {
          if (!(error instanceof UnsupportedTemplate)) throw error;
          skipped.push({ providerTemplateId: raw.name, language: raw.language, reason: error.message });
        }
      }
      next = page.next;
      if (next) assertGraphUrl(next);
    }
    return { templates, skipped };
  }

  private async fetchPage(url: string): Promise<{ data: readonly unknown[]; next?: string }> {
    const transport = this.options.transport ?? fetch;
    const response = await transport(url, { method: "GET", headers: { authorization: `Bearer ${this.options.accessToken}` } });
    if (!response.ok) throw new MetaCloudApiError(response.status, `Meta template listing failed with status ${response.status}.`);
    const payload = asRecord(await response.json());
    if (!payload || !Array.isArray(payload.data)) throw new MetaCloudApiError(response.status, "Meta template listing response was malformed.");
    const next = asRecord(payload.paging)?.next;
    return { data: payload.data, ...(typeof next === "string" && next ? { next } : {}) };
  }
}
