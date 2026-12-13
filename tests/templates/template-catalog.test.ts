import { describe, expect, it } from "vitest";
import { TemplateCatalog, TemplateCatalogError } from "../../src/modules/templates/application/template-catalog.js";

const approved = {
  id: "template-1",
  organizationId: "org-1",
  providerTemplateId: "welcome_v2",
  language: "id",
  category: "UTILITY" as const,
  status: "APPROVED" as const,
  parameterFormat: "NAMED" as const,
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

  it("rejects a media header variable that is not an HTTPS URL", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => ({ ...approved, variables: ["header.image", "1"] }) });

    await expect(catalog.validateForDispatch({ organizationId: "org-1", templateId: "welcome_v2", language: "id", variables: { "header.image": "http://cdn.example.test/a.jpg", "1": "Ari" } }))
      .rejects.toMatchObject({ code: "TEMPLATE_VARIABLES_INVALID" });
    await expect(catalog.validateForDispatch({ organizationId: "org-1", templateId: "welcome_v2", language: "id", variables: { "header.image": "https://cdn.example.test/a.jpg", "1": "Ari" } }))
      .resolves.toMatchObject({ providerTemplateId: "welcome_v2" });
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

  it("previews the stored body of the selected template language", async () => {
    const lookups: unknown[] = [];
    const catalog = new TemplateCatalog({ findByProviderId: async (...args) => { lookups.push(args); return { ...approved, variables: ["1", "2"], body: "Hai {{1}}, kode {{2}}." }; } });

    await expect(catalog.previewAuthorized(
      { userId: "user-2", organizationId: "org-1", roles: ["ANALYST"] },
      { templateId: "welcome_v2", language: "id", variables: { "1": "Ari" } },
    )).resolves.toEqual({ rendered: "Hai Ari, kode {{2}}.", missingVariables: ["2"] });
    expect(lookups).toEqual([["org-1", "welcome_v2", "id"]]);
  });

  it("rejects a preview for a template that is missing or has no stored body", async () => {
    const context = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER" as const] };

    await expect(new TemplateCatalog({ findByProviderId: async () => null }).previewAuthorized(context, { templateId: "nope", language: "id", variables: {} }))
      .rejects.toMatchObject({ code: "TEMPLATE_NOT_FOUND" });
    await expect(new TemplateCatalog({ findByProviderId: async () => approved }).previewAuthorized(context, { templateId: "welcome_v2", language: "id", variables: {} }))
      .rejects.toMatchObject({ code: "TEMPLATE_BODY_UNAVAILABLE" });
  });

  it("lists the organization catalog for a reader", async () => {
    let organizationId: string | undefined;
    const catalog = new TemplateCatalog({
      findByProviderId: async () => null,
      upsert: async () => { throw new Error("not expected"); },
      list: async (id) => { organizationId = id; return [{ ...approved, name: "welcome_v2" }]; },
    });

    await expect(catalog.listAuthorized({ userId: "user-2", organizationId: "org-1", roles: ["ANALYST"] })).resolves.toEqual([{ ...approved, name: "welcome_v2" }]);
    expect(organizationId).toBe("org-1");
  });

  it("refuses to dispatch a positional template whose variables are not numbered", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => ({ ...approved, parameterFormat: "POSITIONAL" as const, variables: ["firstName", "code"] }) });

    await expect(catalog.validateForDispatch({ organizationId: "org-1", templateId: "welcome_v2", language: "id", variables: { firstName: "Ari", code: "X1" } }))
      .rejects.toMatchObject({ code: "TEMPLATE_VARIABLES_INVALID", message: expect.stringContaining("numbered") });
  });

  it("rejects a positional catalog entry with named body variables", async () => {
    const catalog = new TemplateCatalog({ findByProviderId: async () => null, upsert: async () => { throw new Error("not expected"); } });
    const context = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER" as const] };

    await expect(catalog.upsertAuthorized(context, { providerTemplateId: "t", name: "t", language: "id", category: "UTILITY", status: "APPROVED", variables: ["firstName"] }))
      .rejects.toThrow("Positional templates must use numbered variables");
    await expect(catalog.upsertAuthorized(context, { providerTemplateId: "t", name: "t", language: "id", category: "UTILITY", status: "APPROVED", variables: ["header.image", "1", "button.0"] }))
      .rejects.toThrow("not expected");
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
