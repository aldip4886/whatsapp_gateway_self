import { describe, expect, it } from "vitest";
import { PrismaGroupRepository } from "../../src/adapters/database/group-repository.js";

describe("PrismaGroupRepository", () => {
  it("creates or reuses an organization group and adds an active organization contact", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaGroupRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        contact: { findFirst: async (request: unknown) => { requests.push({ contact: request }); return { id: "contact-1" }; } },
        contactGroup: { upsert: async (request: unknown) => { requests.push({ group: request }); return { id: "group-1", organizationId: "org-1", name: "Webinar", key: "webinar" }; } },
        contactGroupMember: { upsert: async (request: unknown) => { requests.push({ member: request }); return {}; } },
      }),
    } as never);

    await expect(repository.addMember({ organizationId: "org-1", contactId: "contact-1", name: "Webinar", key: "webinar" })).resolves.toMatchObject({ id: "group-1", key: "webinar" });
    expect(requests).toHaveLength(3);
  });

  it("lists organization groups by name", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaGroupRepository({ contactGroup: { findMany: async (request: unknown) => { requests.push(request); return [{ id: "group-1", organizationId: "org-1", name: "VIP", key: "vip" }]; } } } as never);

    await expect(repository.list("org-1")).resolves.toEqual([{ id: "group-1", organizationId: "org-1", name: "VIP", key: "vip" }]);
    expect(requests).toEqual([{ where: { organizationId: "org-1" }, orderBy: { name: "asc" }, select: { id: true, organizationId: true, name: true, key: true } }]);
  });
});
