import { describe, expect, it } from "vitest";
import { TemplateCatalog, TemplateCatalogError } from "../../src/modules/templates/application/template-catalog.js";

const approved = {
  id: "template-1",
  organizationId: "org-1",
  providerTemplateId: "welcome_v2",
  language: "id",
  category: "UTILITY" as const,
  status: "APPROVED" as const,
  variables: ["firstName"] as const,
};

describe("TemplateCatalog", () => {
  it("accepts an approved template with an exact variable set", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => approved });

    await expect(catalog.validateForDispatch({
      organizationId: "org-1",
      templateId: "welcome_v2",
      language: "id",
      variables: { firstName: "Ari" },
    })).resolves.toEqual(approved);
  });

  it("looks up the catalog entry for the requested template language", async () => {
    const lookups: unknown[] = [];
    const catalog = new TemplateCatalog({ findByProviderId: async (...args) => { lookups.push(args); return { ...approved, language: "en" }; } });

    await catalog.validateForDispatch({ organizationId: "org-1", templateId: "welcome_v2", language: "en", variables: { firstName: "Ari" } });
    expect(lookups).toEqual([["org-1", "welcome_v2", "en"]]);
  });

  it("rejects unapproved templates before dispatch", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => ({ ...approved, status: "PENDING" as const }) });

    await expect(catalog.validateForDispatch({
      organizationId: "org-1",
      templateId: "welcome_v2",
      language: "id",
      variables: { firstName: "Ari" },
    })).rejects.toMatchObject({ code: "TEMPLATE_NOT_APPROVED" } satisfies Partial<TemplateCatalogError>);
  });

  it("rejects missing and unexpected variables", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => approved });

    await expect(catalog.validateForDispatch({
      organizationId: "org-1",
      templateId: "welcome_v2",
      language: "id",
      variables: { lastName: "Putra" },
    })).rejects.toMatchObject({ code: "TEMPLATE_VARIABLES_INVALID" } satisfies Partial<TemplateCatalogError>);
  });

  it("records a catalog change with an authorized campaign manager", async () => {
    const saved = { ...approved, status: "PENDING" as const, variables: [] as const };
    const writes: unknown[] = [];
    const catalog = new TemplateCatalog({
      findByProviderId: async () => null,
      upsert: async (input) => ({ ...saved, ...input }),
    }, { record: async (event) => { writes.push(event); } });

    await expect(catalog.upsertAuthorized(
      { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] },
      { providerTemplateId: "welcome_v2", name: "Welcome", language: "id", category: "UTILITY", status: "PENDING", variables: [] },
    )).resolves.toMatchObject({ providerTemplateId: "welcome_v2", status: "PENDING" });
    expect(writes).toHaveLength(1);
  });
});
