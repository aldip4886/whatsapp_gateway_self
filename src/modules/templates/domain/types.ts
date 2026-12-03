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

export interface TemplateRepository {
  findByProviderId(organizationId: string, providerTemplateId: string): Promise<ApprovedTemplate | null>;
}
