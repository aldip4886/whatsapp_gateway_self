import type { DatabaseClient } from "./prisma-client.js";
import type { Prisma } from "@prisma/client";
import type { ApprovedTemplate, TemplateCatalogInput, TemplateManagementRepository } from "../../modules/templates/domain/types.js";

function variablesFromJson(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new Error("Stored template variables are invalid.");
  }
  return value;
}

export class PrismaTemplateRepository implements TemplateManagementRepository {
  constructor(private readonly database: DatabaseClient) {}

  async findByProviderId(organizationId: string, providerTemplateId: string, language: string): Promise<ApprovedTemplate | null> {
    const template = await this.database.messageTemplate.findUnique({
      where: { organizationId_providerTemplateId_language: { organizationId, providerTemplateId, language } },
    });
    if (!template) return null;
    return this.toDomain(template);
  }

  async upsert(input: TemplateCatalogInput): Promise<ApprovedTemplate> {
    return this.database.$transaction(async (transaction) => {
      const existing = await transaction.messageTemplate.findUnique({
        where: { organizationId_providerTemplateId_language: { organizationId: input.organizationId, providerTemplateId: input.providerTemplateId, language: input.language } },
      });
      const version = (existing?.version ?? 0) + 1;
      const data = {
        name: input.name,
        language: input.language,
        category: input.category,
        status: input.status,
        variables: [...input.variables] as Prisma.InputJsonValue,
        version,
      };
      const template = existing
        ? await transaction.messageTemplate.update({ where: { id: existing.id }, data })
        : await transaction.messageTemplate.create({ data: { ...data, organizationId: input.organizationId, providerTemplateId: input.providerTemplateId } });
      await transaction.templateChange.create({
        data: {
          templateId: template.id,
          version,
          status: template.status,
          snapshot: { providerTemplateId: template.providerTemplateId, name: template.name, language: template.language, category: template.category, variables: [...input.variables] },
        },
      });
      return this.toDomain(template);
    });
  }

  private toDomain(template: {
    id: string; organizationId: string; providerTemplateId: string; language: string;
    category: ApprovedTemplate["category"]; status: ApprovedTemplate["status"]; variables: unknown;
  }): ApprovedTemplate {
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
