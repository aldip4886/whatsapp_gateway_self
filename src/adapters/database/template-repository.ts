import type { DatabaseClient } from "./prisma-client.js";
import type { ApprovedTemplate, TemplateRepository } from "../../modules/templates/domain/types.js";

function variablesFromJson(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new Error("Stored template variables are invalid.");
  }
  return value;
}

export class PrismaTemplateRepository implements TemplateRepository {
  constructor(private readonly database: DatabaseClient) {}

  async findByProviderId(organizationId: string, providerTemplateId: string): Promise<ApprovedTemplate | null> {
    const template = await this.database.messageTemplate.findUnique({
      where: { organizationId_providerTemplateId: { organizationId, providerTemplateId } },
    });
    if (!template) return null;
    return {
      id: template.id,
      organizationId: template.organizationId,
      providerTemplateId: template.providerTemplateId,
      language: template.language,
      category: template.category,
      status: template.status,
      variables: variablesFromJson(template.variables),
    };
  }
}
