import type { ApprovedTemplate, TemplateRepository } from "../domain/types.js";

export type TemplateDispatchInput = {
  organizationId: string;
  templateId: string;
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
  constructor(private readonly repository: TemplateRepository) {}

  async validateForDispatch(input: TemplateDispatchInput): Promise<ApprovedTemplate> {
    const template = await this.repository.findByProviderId(input.organizationId, input.templateId);
    if (!template) throw new TemplateCatalogError("TEMPLATE_NOT_FOUND", "Template was not found for the authorized organization.");
    if (template.status !== "APPROVED") throw new TemplateCatalogError("TEMPLATE_NOT_APPROVED", "Template is not approved for sending.");

    const expected = new Set(template.variables);
    const received = Object.keys(input.variables);
    if (received.length !== expected.size || received.some((name) => !expected.has(name))) {
      throw new TemplateCatalogError("TEMPLATE_VARIABLES_INVALID", "Template variables do not match the approved template.");
    }
    return template;
  }
}
