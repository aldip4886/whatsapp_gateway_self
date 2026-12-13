import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type { ApprovedTemplate, TemplateCatalogInput, TemplateManagementRepository, TemplateRepository } from "../domain/types.js";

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
    readonly code: "TEMPLATE_NOT_FOUND" | "TEMPLATE_NOT_APPROVED" | "TEMPLATE_VARIABLES_INVALID",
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

    const expected = new Set(template.variables);
    const received = Object.keys(input.variables);
    if (received.length !== expected.size || received.some((name) => !expected.has(name))) {
      throw new TemplateCatalogError("TEMPLATE_VARIABLES_INVALID", "Template variables do not match the approved template.");
    }
    return template;
  }

  async upsertAuthorized(context: AuthorizationContext, input: Omit<TemplateCatalogInput, "organizationId">): Promise<ApprovedTemplate> {
    requirePermission(context, "template:write");
    if (!input.providerTemplateId.trim() || !input.name.trim() || !input.language.trim()) {
      throw new Error("Template provider ID, name, and language are required.");
    }
    if (input.variables.some((name) => !name.trim()) || new Set(input.variables).size !== input.variables.length) {
      throw new Error("Template variable names must be unique non-empty strings.");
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
