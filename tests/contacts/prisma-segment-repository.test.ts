import { describe, expect, it } from "vitest";
import { PrismaSegmentRepository } from "../../src/adapters/database/segment-repository.js";

describe("PrismaSegmentRepository", () => {
  it("stores organization-scoped tag and group rules transactionally", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaSegmentRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        tag: { findMany: async (request: unknown) => { requests.push({ tags: request }); return [{ id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }]; } },
        contactGroup: { findMany: async (request: unknown) => { requests.push({ groups: request }); return [{ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" }]; } },
        contactSegment: { create: async (request: unknown) => { requests.push({ segment: request }); return { id: "segment-1", organizationId: "org-1", name: "Webinar", key: "webinar", match: "ALL", tags: [{ tagId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" }], groups: [{ groupId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" }] }; } },
      }),
    } as never);

    await expect(repository.create({
      organizationId: "org-1",
      name: "Webinar",
      key: "webinar",
      match: "ALL",
      tagIds: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"],
      groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
    })).resolves.toMatchObject({ id: "segment-1", tagIds: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"], groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"] });
    expect(requests).toHaveLength(3);
  });

  it("replaces organization-scoped segment rules transactionally", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaSegmentRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        tag: { findMany: async (request: unknown) => { requests.push({ tags: request }); return []; } },
        contactGroup: { findMany: async (request: unknown) => { requests.push({ groups: request }); return [{ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" }]; } },
        contactSegment: {
          findFirst: async (request: unknown) => { requests.push({ existing: request }); return { id: "segment-1" }; },
          update: async (request: unknown) => { requests.push({ segment: request }); return { id: "segment-1", organizationId: "org-1", name: "Webinar 2027", key: "webinar 2027", match: "ANY", tags: [], groups: [{ groupId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb" }] }; },
        },
      }),
    } as never);

    await expect(repository.replace({
      id: "segment-1",
      organizationId: "org-1",
      name: "Webinar 2027",
      key: "webinar 2027",
      match: "ANY",
      tagIds: [],
      groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
    })).resolves.toMatchObject({ id: "segment-1", groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"] });
    expect(requests).toHaveLength(3);
    expect(requests).toContainEqual({ existing: { where: { id: "segment-1", organizationId: "org-1" }, select: { id: true } } });
  });
});
