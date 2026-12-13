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
};

export type TemplateCatalogInput = {
  organizationId: string;
  providerTemplateId: string;
  name: string;
  language: string;
  category: TemplateCategory;
  status: TemplateStatus;
  variables: readonly string[];
};

export interface TemplateRepository {
  findByProviderId(organizationId: string, providerTemplateId: string, language: string): Promise<ApprovedTemplate | null>;
}

export interface TemplateManagementRepository extends TemplateRepository {
  upsert(input: TemplateCatalogInput): Promise<ApprovedTemplate>;
}
