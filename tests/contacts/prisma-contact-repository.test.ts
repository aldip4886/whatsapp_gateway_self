import { describe, expect, it } from "vitest";
import { PrismaContactRepository } from "../../src/adapters/database/contact-repository.js";

describe("PrismaContactRepository", () => {
  it("lists only active contacts in the requested organization", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaContactRepository({
      contact: {
        findMany: async (request: unknown) => {
          requests.push(request);
          return [{ id: "contact-1", organizationId: "org-1", phoneE164: "+628120000001", name: "Ari", createdAt: new Date(), updatedAt: new Date(), deletedAt: null }];
        },
        count: async () => 1,
      },
    } as never);

    await expect(repository.list({ organizationId: "org-1", query: "+62 812-0000-0001", page: 1, limit: 25 })).resolves.toMatchObject({ total: 1, contacts: [{ phoneE164: "+628120000001", name: "Ari" }] });
    expect(requests[0]).toMatchObject({ where: { organizationId: "org-1", deletedAt: null }, skip: 0, take: 25 });
  });

  it("marks a contact deleted without crossing organization boundaries", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaContactRepository({
      contact: {
        updateMany: async (request: unknown) => {
          requests.push(request);
          return { count: 1 };
        },
      },
    } as never);

    await repository.remove("org-1", "contact-1");
    expect(requests).toEqual([{ where: { id: "contact-1", organizationId: "org-1", deletedAt: null }, data: { deletedAt: expect.any(Date) } }]);
  });

  it("restores a deleted identity through contact creation", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaContactRepository({
      contact: {
        upsert: async (request: unknown) => {
          requests.push(request);
          return { id: "contact-1", organizationId: "org-1", phoneE164: "+628120000001", name: "Ari", createdAt: new Date(), updatedAt: new Date(), deletedAt: null };
        },
      },
    } as never);

    await repository.create({ organizationId: "org-1", phone: "+628120000001", phoneE164: "+628120000001", name: "Ari" });
    expect(requests).toEqual([{ where: { organizationId_phoneE164: { organizationId: "org-1", phoneE164: "+628120000001" } }, create: { organizationId: "org-1", phoneE164: "+628120000001", name: "Ari" }, update: { deletedAt: null, name: "Ari" } }]);
  });
});
