import { describe, expect, it } from "vitest";
import { TemplateSynchronizer } from "../../src/modules/templates/application/template-sync.js";
import type { CatalogTemplate, ProviderTemplate, TemplateCatalogInput } from "../../src/modules/templates/domain/types.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const manager: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] };
const analyst: AuthorizationContext = { userId: "user-2", organizationId: "org-1", roles: ["ANALYST"] };

const provider = (overrides: Partial<ProviderTemplate>): ProviderTemplate => ({
  providerTemplateId: "welcome", name: "welcome", language: "id", category: "UTILITY", status: "APPROVED", variables: ["1"], ...overrides,
});
const stored = (overrides: Partial<CatalogTemplate>): CatalogTemplate => ({
  id: "t-1", organizationId: "org-1", providerTemplateId: "welcome", name: "welcome", language: "id", category: "UTILITY", status: "APPROVED", variables: ["1"], ...overrides,
});

function harness(templates: ProviderTemplate[], existing: CatalogTemplate[]) {
  const writes: TemplateCatalogInput[] = [];
  const events: unknown[] = [];
  const synchronizer = new TemplateSynchronizer(
    { listTemplates: async () => ({ templates, skipped: [{ providerTemplateId: "named", language: "id", reason: "Named template parameters are not supported." }] }) },
    {
      list: async (organizationId) => { expect(organizationId).toBe("org-1"); return existing; },
      upsert: async (input) => { writes.push(input); return { id: "t-x", ...input }; },
    },
    { record: async (event) => { events.push(event); } },
  );
  return { synchronizer, writes, events };
}

describe("TemplateSynchronizer", () => {
  it("requires template:write", async () => {
    const { synchronizer } = harness([], []);
    await expect(synchronizer.sync(analyst)).rejects.toThrow();
  });

  it("creates new variants, updates changed ones, and leaves identical ones untouched", async () => {
    const { synchronizer, writes } = harness(
      [provider({}), provider({ language: "en", status: "PENDING" }), provider({ providerTemplateId: "promo", name: "promo", variables: [] })],
      [stored({}), stored({ id: "t-2", language: "en", status: "APPROVED" })],
    );

    await expect(synchronizer.sync(manager)).resolves.toEqual({
      created: 1,
      updated: 1,
      unchanged: 1,
      deactivated: 0,
      skipped: [{ providerTemplateId: "named", language: "id", reason: "Named template parameters are not supported." }],
    });
    expect(writes).toEqual([
      { organizationId: "org-1", providerTemplateId: "welcome", name: "welcome", language: "en", category: "UTILITY", status: "PENDING", variables: ["1"] },
      { organizationId: "org-1", providerTemplateId: "promo", name: "promo", language: "id", category: "UTILITY", status: "APPROVED", variables: [] },
    ]);
  });

  it("updates a variant when only its provider body text changed", async () => {
    const { synchronizer, writes } = harness([provider({ body: "Hai {{1}}, selamat datang." })], [stored({ body: "Hai {{1}}." })]);

    await expect(synchronizer.sync(manager)).resolves.toMatchObject({ updated: 1, unchanged: 0 });
    expect(writes).toEqual([expect.objectContaining({ body: "Hai {{1}}, selamat datang." })]);
  });

  it("updates a variant when its parameter format changed", async () => {
    const { synchronizer } = harness([provider({ parameterFormat: "NAMED", variables: ["first_name"] })], [stored({ variables: ["first_name"] })]);

    await expect(synchronizer.sync(manager)).resolves.toMatchObject({ updated: 1 });
  });

  it("treats a missing parameter format as positional when comparing", async () => {
    const { synchronizer } = harness([provider({ parameterFormat: "POSITIONAL" })], [stored({})]);

    await expect(synchronizer.sync(manager)).resolves.toMatchObject({ unchanged: 1 });
  });

  it("pauses sendable catalog entries that no longer exist at the provider", async () => {
    const { synchronizer, writes } = harness([], [stored({}), stored({ id: "t-2", language: "en", status: "REJECTED" }), stored({ id: "t-3", providerTemplateId: "old", name: "old", status: "PENDING" })]);

    await expect(synchronizer.sync(manager)).resolves.toMatchObject({ deactivated: 2 });
    expect(writes.map((write) => [write.providerTemplateId, write.language, write.status])).toEqual([["welcome", "id", "PAUSED"], ["old", "id", "PAUSED"]]);
  });

  it("audits the synchronization summary", async () => {
    const { synchronizer, events } = harness([provider({})], []);

    await synchronizer.sync(manager);
    expect(events).toEqual([{ organizationId: "org-1", type: "template.catalog.synced", payload: { created: 1, updated: 0, unchanged: 0, deactivated: 0, skipped: 1 } }]);
  });
});
