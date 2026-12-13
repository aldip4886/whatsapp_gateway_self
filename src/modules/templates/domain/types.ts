import type { TemplateParameterFormat } from "./template-variables.js";

export type { TemplateParameterFormat };
export type TemplateCategory = "AUTHENTICATION" | "MARKETING" | "UTILITY";
export type TemplateStatus = "APPROVED" | "PENDING" | "REJECTED" | "PAUSED";

export type ApprovedTemplate = {
  id: string;
  organizationId: string;
  providerTemplateId: string;
  language: string;
  category: TemplateCategory;
  status: TemplateStatus;
  variables: readonly string[];
  /** Absent means POSITIONAL. */
  parameterFormat?: TemplateParameterFormat;
  /** Provider body text with its placeholders, when known. */
  body?: string;
};

export type TemplateCatalogInput = {
  organizationId: string;
  providerTemplateId: string;
  name: string;
  language: string;
  category: TemplateCategory;
  status: TemplateStatus;
  variables: readonly string[];
  parameterFormat?: TemplateParameterFormat;
  body?: string;
};

export type CatalogTemplate = ApprovedTemplate & { name: string };

export type ProviderTemplate = Omit<TemplateCatalogInput, "organizationId">;

export type SkippedProviderTemplate = {
  providerTemplateId: string;
  language: string;
  reason: string;
};

export interface TemplateSource {
  listTemplates(): Promise<{ templates: readonly ProviderTemplate[]; skipped: readonly SkippedProviderTemplate[] }>;
}

export interface TemplateSyncRepository {
  list(organizationId: string): Promise<readonly CatalogTemplate[]>;
  upsert(input: TemplateCatalogInput): Promise<ApprovedTemplate>;
}

export interface TemplateRepository {
  findByProviderId(organizationId: string, providerTemplateId: string, language: string): Promise<ApprovedTemplate | null>;
}

export interface TemplateManagementRepository extends TemplateRepository {
  upsert(input: TemplateCatalogInput): Promise<ApprovedTemplate>;
  list(organizationId: string): Promise<readonly CatalogTemplate[]>;
}
