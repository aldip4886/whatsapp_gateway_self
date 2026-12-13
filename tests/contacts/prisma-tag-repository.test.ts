import { describe, expect, it } from "vitest";
import { PrismaTagRepository } from "../../src/adapters/database/tag-repository.js";

describe("PrismaTagRepository", () => {
  it("creates or reuses an organization tag and assigns it only to an active organization contact", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaTagRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        contact: { findFirst: async (request: unknown) => { requests.push({ contact: request }); return { id: "contact-1" }; } },
        tag: { upsert: async (request: unknown) => { requests.push({ tag: request }); return { id: "tag-1", organizationId: "org-1", name: "Pelanggan Baru", key: "pelanggan baru" }; } },
        contactTag: { upsert: async (request: unknown) => { requests.push({ contactTag: request }); return { contactId: "contact-1", tagId: "tag-1" }; } },
      }),
    } as never);

    await expect(repository.assign({ organizationId: "org-1", contactId: "contact-1", name: "Pelanggan Baru", key: "pelanggan baru" })).resolves.toEqual({ id: "tag-1", organizationId: "org-1", name: "Pelanggan Baru", key: "pelanggan baru" });
    expect(requests).toEqual([
      { contact: { where: { id: "contact-1", organizationId: "org-1", deletedAt: null }, select: { id: true } } },
      { tag: { where: { organizationId_key: { organizationId: "org-1", key: "pelanggan baru" } }, create: { organizationId: "org-1", name: "Pelanggan Baru", key: "pelanggan baru" }, update: { name: "Pelanggan Baru" } } },
      { contactTag: { where: { contactId_tagId: { contactId: "contact-1", tagId: "tag-1" } }, create: { contactId: "contact-1", tagId: "tag-1" }, update: {} } },
    ]);
  });

  it("lists organization tags by name", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaTagRepository({ tag: { findMany: async (request: unknown) => { requests.push(request); return [{ id: "tag-1", organizationId: "org-1", name: "VIP", key: "vip" }]; } } } as never);

    await expect(repository.list("org-1")).resolves.toEqual([{ id: "tag-1", organizationId: "org-1", name: "VIP", key: "vip" }]);
    expect(requests).toEqual([{ where: { organizationId: "org-1" }, orderBy: { name: "asc" }, select: { id: true, organizationId: true, name: true, key: true } }]);
  });
});
