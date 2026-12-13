import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type { ApprovedTemplate, CatalogTemplate, TemplateCatalogInput, TemplateManagementRepository, TemplateRepository } from "../domain/types.js";
import { renderTemplatePreview, type TemplatePreview } from "./template-preview.js";
import { hasPositionalNames, variableSlot } from "../domain/template-variables.js";

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** Meta's limit for template body text. */
const MAX_TEMPLATE_BODY_LENGTH = 1_024;

export type TemplatePreviewInput = {
  templateId: string;
  language: string;
  variables: Readonly<Record<string, string>>;
};

export type TemplateDispatchInput = {
  organizationId: string;
  templateId: string;
  language: string;
  variables: Readonly<Record<string, string>>;
};

export interface TemplateDispatchValidator {
  validateForDispatch(input: TemplateDispatchInput): Promise<ApprovedTemplate>;
}

export class TemplateCatalogError extends Error {
  constructor(
    readonly code: "TEMPLATE_NOT_FOUND" | "TEMPLATE_NOT_APPROVED" | "TEMPLATE_VARIABLES_INVALID" | "TEMPLATE_BODY_UNAVAILABLE",
    message: string,
  ) {
    super(message);
    this.name = "TemplateCatalogError";
  }
}

export class TemplateCatalog implements TemplateDispatchValidator {
  constructor(private readonly repository: TemplateRepository | TemplateManagementRepository, private readonly audit?: AuditWriter) {}

  async validateForDispatch(input: TemplateDispatchInput): Promise<ApprovedTemplate> {
    const template = await this.repository.findByProviderId(input.organizationId, input.templateId, input.language);
    if (!template) throw new TemplateCatalogError("TEMPLATE_NOT_FOUND", "Template was not found for the authorized organization.");
    if (template.status !== "APPROVED") throw new TemplateCatalogError("TEMPLATE_NOT_APPROVED", "Template is not approved for sending.");
    if (template.parameterFormat !== "NAMED" && !hasPositionalNames(template.variables)) {
      throw new TemplateCatalogError("TEMPLATE_VARIABLES_INVALID", "Positional template variables must be numbered; mark the template NAMED or synchronize it from the provider.");
    }

    const expected = new Set(template.variables);
    const received = Object.keys(input.variables);
    if (received.length !== expected.size || received.some((name) => !expected.has(name))) {
      throw new TemplateCatalogError("TEMPLATE_VARIABLES_INVALID", "Template variables do not match the approved template.");
    }
    for (const [key, value] of Object.entries(input.variables)) {
      if (!value.trim()) throw new TemplateCatalogError("TEMPLATE_VARIABLES_INVALID", "Template variable values cannot be blank.");
      if (variableSlot(key).component === "header-media" && !isHttpsUrl(value)) {
        throw new TemplateCatalogError("TEMPLATE_VARIABLES_INVALID", "Template media header variables must be HTTPS URLs.");
      }
    }
    return template;
  }

  async listAuthorized(context: AuthorizationContext): Promise<readonly CatalogTemplate[]> {
    requirePermission(context, "template:read");
    if (!("list" in this.repository) || typeof this.repository.list !== "function") {
      throw new Error("Template catalog listing is unavailable.");
    }
    return this.repository.list(context.organizationId);
  }

  async previewAuthorized(context: AuthorizationContext, input: TemplatePreviewInput): Promise<TemplatePreview> {
    requirePermission(context, "template:read");
    const template = await this.repository.findByProviderId(context.organizationId, input.templateId, input.language);
    if (!template) throw new TemplateCatalogError("TEMPLATE_NOT_FOUND", "Template was not found for the authorized organization.");
    if (template.body === undefined) {
      throw new TemplateCatalogError("TEMPLATE_BODY_UNAVAILABLE", "Template has no stored body to preview; synchronize it from the provider first.");
    }
    return renderTemplatePreview(template.body, input.variables);
  }

  async upsertAuthorized(context: AuthorizationContext, input: Omit<TemplateCatalogInput, "organizationId">): Promise<ApprovedTemplate> {
    requirePermission(context, "template:write");
    if (!input.providerTemplateId.trim() || !input.name.trim() || !input.language.trim()) {
      throw new Error("Template provider ID, name, and language are required.");
    }
    if (input.variables.some((name) => !name.trim()) || new Set(input.variables).size !== input.variables.length) {
      throw new Error("Template variable names must be unique non-empty strings.");
    }
    if (input.parameterFormat !== "NAMED" && !hasPositionalNames(input.variables.map((name) => name.trim()))) {
      throw new Error("Positional templates must use numbered variables such as 1, 2 or header.1; use parameterFormat NAMED for named variables.");
    }
    if (input.body !== undefined && (!input.body.trim() || input.body.length > MAX_TEMPLATE_BODY_LENGTH)) {
      throw new Error(`Template body must contain between 1 and ${MAX_TEMPLATE_BODY_LENGTH} characters.`);
    }
    if (!("upsert" in this.repository) || typeof this.repository.upsert !== "function") {
      throw new Error("Template catalog management is unavailable.");
    }
    const template = await this.repository.upsert({
      ...input,
      providerTemplateId: input.providerTemplateId.trim(),
      name: input.name.trim(),
      language: input.language.trim(),
      variables: input.variables.map((name) => name.trim()),
      organizationId: context.organizationId,
    });
    await this.audit?.record({
      organizationId: context.organizationId,
      type: "template.catalog.updated",
      payload: { templateId: template.id, providerTemplateId: template.providerTemplateId, status: template.status },
    });
    return template;
  }
}
