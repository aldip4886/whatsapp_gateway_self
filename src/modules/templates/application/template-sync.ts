import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type {
  CatalogTemplate,
  ProviderTemplate,
  SkippedProviderTemplate,
  TemplateSource,
  TemplateStatus,
  TemplateSyncRepository,
} from "../domain/types.js";

export type TemplateSyncResult = {
  created: number;
  updated: number;
  unchanged: number;
  deactivated: number;
  skipped: readonly SkippedProviderTemplate[];
};

/** Statuses that already block dispatch, so a vanished template needs no change. */
const INACTIVE_STATUSES: ReadonlySet<TemplateStatus> = new Set(["PAUSED", "REJECTED"]);

function variantKey(template: { providerTemplateId: string; language: string }): string {
  return `${template.providerTemplateId}\u0000${template.language}`;
}

function isUnchanged(existing: CatalogTemplate, incoming: ProviderTemplate): boolean {
  return existing.name === incoming.name
    && existing.category === incoming.category
    && existing.status === incoming.status
    && existing.body === incoming.body
    && (existing.parameterFormat ?? "POSITIONAL") === (incoming.parameterFormat ?? "POSITIONAL")
    && existing.variables.length === incoming.variables.length
    && existing.variables.every((name, index) => name === incoming.variables[index]);
}

/**
 * Mirrors the provider's template catalog into the organization catalog. Each
 * changed variant is written through the versioned upsert, so history is kept.
 */
export class TemplateSynchronizer {
  constructor(
    private readonly source: TemplateSource,
    private readonly repository: TemplateSyncRepository,
    private readonly audit?: AuditWriter,
  ) {}

  async sync(context: AuthorizationContext): Promise<TemplateSyncResult> {
    requirePermission(context, "template:write");
    const { organizationId } = context;
    const [{ templates, skipped }, existing] = await Promise.all([
      this.source.listTemplates(),
      this.repository.list(organizationId),
    ]);
    const existingByKey = new Map(existing.map((template) => [variantKey(template), template]));
    const providerKeys = new Set(templates.map(variantKey));
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let deactivated = 0;

    for (const template of templates) {
      const current = existingByKey.get(variantKey(template));
      if (current && isUnchanged(current, template)) {
        unchanged += 1;
        continue;
      }
      await this.repository.upsert({ ...template, organizationId });
      if (current) updated += 1;
      else created += 1;
    }

    for (const template of existing) {
      if (providerKeys.has(variantKey(template)) || INACTIVE_STATUSES.has(template.status)) continue;
      await this.repository.upsert({
        organizationId,
        providerTemplateId: template.providerTemplateId,
        name: template.name,
        language: template.language,
        category: template.category,
        status: "PAUSED",
        variables: template.variables,
        ...(template.body === undefined ? {} : { body: template.body }),
        ...(template.parameterFormat === undefined ? {} : { parameterFormat: template.parameterFormat }),
      });
      deactivated += 1;
    }

    const result = { created, updated, unchanged, deactivated, skipped };
    await this.audit?.record({
      organizationId,
      type: "template.catalog.synced",
      payload: { created, updated, unchanged, deactivated, skipped: skipped.length },
    });
    return result;
  }
}
