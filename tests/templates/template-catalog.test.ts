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
      variables: { firstName: "Ari" },
    })).resolves.toEqual(approved);
  });

  it("rejects unapproved templates before dispatch", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => ({ ...approved, status: "PENDING" as const }) });

    await expect(catalog.validateForDispatch({
      organizationId: "org-1",
      templateId: "welcome_v2",
      variables: { firstName: "Ari" },
    })).rejects.toMatchObject({ code: "TEMPLATE_NOT_APPROVED" } satisfies Partial<TemplateCatalogError>);
  });

  it("rejects missing and unexpected variables", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => approved });

    await expect(catalog.validateForDispatch({
      organizationId: "org-1",
      templateId: "welcome_v2",
      variables: { lastName: "Putra" },
    })).rejects.toMatchObject({ code: "TEMPLATE_VARIABLES_INVALID" } satisfies Partial<TemplateCatalogError>);
  });
});
