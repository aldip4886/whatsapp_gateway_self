import { describe, expect, it } from "vitest";
import { PrismaTemplateRepository } from "../../src/adapters/database/template-repository.js";

const row = {
  id: "template-1",
  organizationId: "org-1",
  providerTemplateId: "welcome_v2",
  name: "welcome_v2",
  language: "en",
  category: "UTILITY",
  status: "APPROVED",
  variables: ["1"],
  version: 1,
};

describe("PrismaTemplateRepository", () => {
  it("finds a template by organization, provider template name, and language", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaTemplateRepository({
      messageTemplate: { findUnique: async (request: unknown) => { requests.push(request); return row; } },
    } as never);

    await expect(repository.findByProviderId("org-1", "welcome_v2", "en")).resolves.toMatchObject({ language: "en" });
    expect(requests).toEqual([{ where: { organizationId_providerTemplateId_language: { organizationId: "org-1", providerTemplateId: "welcome_v2", language: "en" } } }]);
  });

  it("lists the organization catalog with names for synchronization", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaTemplateRepository({
      messageTemplate: { findMany: async (request: unknown) => { requests.push(request); return [row]; } },
    } as never);

    await expect(repository.list("org-1")).resolves.toEqual([{ id: "template-1", organizationId: "org-1", providerTemplateId: "welcome_v2", name: "welcome_v2", language: "en", category: "UTILITY", status: "APPROVED", variables: ["1"] }]);
    expect(requests).toEqual([{ where: { organizationId: "org-1" }, orderBy: [{ providerTemplateId: "asc" }, { language: "asc" }] }]);
  });

  it("versions each language variant of a template independently", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaTemplateRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        messageTemplate: {
          findUnique: async (request: unknown) => { requests.push({ existing: request }); return null; },
          create: async (request: unknown) => { requests.push({ create: request }); return row; },
        },
        templateChange: { create: async () => ({}) },
      }),
    } as never);

    await repository.upsert({ organizationId: "org-1", providerTemplateId: "welcome_v2", name: "welcome_v2", language: "en", category: "UTILITY", status: "APPROVED", variables: ["1"] });
    expect(requests[0]).toEqual({ existing: { where: { organizationId_providerTemplateId_language: { organizationId: "org-1", providerTemplateId: "welcome_v2", language: "en" } } } });
  });
});
