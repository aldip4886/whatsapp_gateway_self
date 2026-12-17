import { describe, expect, it } from "vitest";
import { PrismaCampaignDraftRepository } from "../../src/adapters/database/campaign-draft-repository.js";

describe("PrismaCampaignDraftRepository", () => {
  it("resolves an active organization-scoped tag audience into an immutable snapshot", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaCampaignDraftRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        tag: { findMany: async (request: unknown) => { requests.push({ tags: request }); return [{ id: "cccccccc-cccc-cccc-cccc-cccccccccccc" }]; } },
        contact: { findMany: async (request: unknown) => { requests.push({ contacts: request }); return [{ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", phoneE164: "+628120000001" }]; } },
        campaign: { create: async (request: { data: unknown }) => { requests.push({ campaign: request }); return { id: "campaign-1", organizationId: "org-1", name: "Tag audience", senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", state: "DRAFT", approvalThreshold: 1000 }; } },
      }),
    } as never);

    await expect(repository.createDraft({
      organizationId: "org-1",
      name: "Tag audience",
      senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      approvalThreshold: 1000,
      tagIds: ["cccccccc-cccc-cccc-cccc-cccccccccccc"],
      message: { kind: "text", body: "Hello" },
    })).resolves.toMatchObject({ id: "campaign-1", recipientCount: 1 });

    expect(requests[0]).toEqual({ tags: { where: { organizationId: "org-1", id: { in: ["cccccccc-cccc-cccc-cccc-cccccccccccc"] } }, select: { id: true } } });
    expect(requests[2]).toMatchObject({ campaign: { data: { audience: { source: "tags", ids: ["cccccccc-cccc-cccc-cccc-cccccccccccc"] } } } });
    expect(requests[1]).toEqual({ contacts: { where: { organizationId: "org-1", deletedAt: null, tags: { some: { tagId: { in: ["cccccccc-cccc-cccc-cccc-cccccccccccc"] } } } }, select: { id: true, phoneE164: true, name: true } } });
  });

  it("resolves an active organization-scoped group audience into an immutable snapshot", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaCampaignDraftRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        contactGroup: { findMany: async (request: unknown) => { requests.push({ groups: request }); return [{ id: "dddddddd-dddd-dddd-dddd-dddddddddddd" }]; } },
        contact: { findMany: async (request: unknown) => { requests.push({ contacts: request }); return [{ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", phoneE164: "+628120000001" }]; } },
        campaign: { create: async (request: { data: unknown }) => { requests.push({ campaign: request }); return { id: "campaign-1", organizationId: "org-1", name: "Group audience", senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", state: "DRAFT", approvalThreshold: 1000 }; } },
      }),
    } as never);

    await expect(repository.createDraft({
      organizationId: "org-1",
      name: "Group audience",
      senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      approvalThreshold: 1000,
      groupIds: ["dddddddd-dddd-dddd-dddd-dddddddddddd"],
      message: { kind: "text", body: "Hello" },
    })).resolves.toMatchObject({ id: "campaign-1", recipientCount: 1 });

    expect(requests[0]).toEqual({ groups: { where: { organizationId: "org-1", id: { in: ["dddddddd-dddd-dddd-dddd-dddddddddddd"] } }, select: { id: true } } });
    expect(requests[1]).toEqual({ contacts: { where: { organizationId: "org-1", deletedAt: null, groups: { some: { groupId: { in: ["dddddddd-dddd-dddd-dddd-dddddddddddd"] } } } }, select: { id: true, phoneE164: true, name: true } } });
  });

  it("resolves an active saved segment with ALL rules into an immutable snapshot", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaCampaignDraftRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        contactSegment: { findMany: async (request: unknown) => { requests.push({ segments: request }); return [{ id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee", match: "ALL", tags: [{ tagId: "cccccccc-cccc-cccc-cccc-cccccccccccc" }], groups: [{ groupId: "dddddddd-dddd-dddd-dddd-dddddddddddd" }], fields: [] }]; } },
        contact: { findMany: async (request: unknown) => { requests.push({ contacts: request }); return [{ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", phoneE164: "+628120000001" }]; } },
        campaign: { create: async (request: { data: unknown }) => { requests.push({ campaign: request }); return { id: "campaign-1", organizationId: "org-1", name: "Segment audience", senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", state: "DRAFT", approvalThreshold: 1000 }; } },
      }),
    } as never);

    await expect(repository.createDraft({
      organizationId: "org-1",
      name: "Segment audience",
      senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      approvalThreshold: 1000,
      segmentIds: ["eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"],
      message: { kind: "text", body: "Hello" },
    })).resolves.toMatchObject({ id: "campaign-1", recipientCount: 1 });

    expect(requests[0]).toEqual({ segments: { where: { organizationId: "org-1", id: { in: ["eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"] } }, select: { id: true, match: true, tags: { select: { tagId: true } }, groups: { select: { groupId: true } }, fields: { select: { field: true, operator: true, value: true } } } } });
    expect(requests[1]).toEqual({ contacts: { where: { organizationId: "org-1", deletedAt: null, OR: [{ AND: [{ tags: { some: { tagId: "cccccccc-cccc-cccc-cccc-cccccccccccc" } } }, { groups: { some: { groupId: "dddddddd-dddd-dddd-dddd-dddddddddddd" } } }] }] }, select: { id: true, phoneE164: true, name: true } } });
  });

  it("resolves saved segment contact-field rules against active contacts", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaCampaignDraftRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        contactSegment: { findMany: async () => [{ id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee", match: "ANY", tags: [], groups: [], fields: [
          { field: "phoneE164", operator: "STARTS_WITH", value: "+6221" },
          { field: "name", operator: "CONTAINS", value: "Budi" },
          { field: "name", operator: "EQUALS", value: "Siti" },
        ] }] },
        contact: { findMany: async (request: unknown) => { requests.push(request); return [{ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", phoneE164: "+62210000001" }]; } },
        campaign: { create: async () => ({ id: "campaign-1", organizationId: "org-1", name: "Field audience", senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", state: "DRAFT", approvalThreshold: 1000 }) },
      }),
    } as never);

    await expect(repository.createDraft({
      organizationId: "org-1",
      name: "Field audience",
      senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      approvalThreshold: 1000,
      segmentIds: ["eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"],
      message: { kind: "text", body: "Hello" },
    })).resolves.toMatchObject({ recipientCount: 1 });
    expect(requests[0]).toEqual({ where: { organizationId: "org-1", deletedAt: null, OR: [{ OR: [
      { phoneE164: { startsWith: "+6221" } },
      { name: { contains: "Budi", mode: "insensitive" } },
      { name: { equals: "Siti", mode: "insensitive" } },
    ] }] }, select: { id: true, phoneE164: true, name: true } });
  });

  it("replaces recipients only for an organization-scoped DRAFT campaign", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaCampaignDraftRepository({
      $transaction: async (callback: (transaction: unknown) => unknown) => callback({
        campaign: {
          findFirst: async (request: unknown) => { requests.push({ existing: request }); return { id: "campaign-1", state: "DRAFT" }; },
          update: async (request: unknown) => { requests.push({ campaign: request }); return { id: "campaign-1", organizationId: "org-1", name: "Updated", senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", state: "DRAFT", approvalThreshold: 1000 }; },
        },
        contact: { findMany: async (request: unknown) => { requests.push({ contacts: request }); return [{ id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", phoneE164: "+628120000001" }]; } },
      }),
    } as never);

    await expect(repository.updateDraft!("campaign-1", {
      organizationId: "org-1",
      name: "Updated",
      senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      approvalThreshold: 1000,
      contactIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
      message: { kind: "text", body: "Updated" },
    })).resolves.toMatchObject({ id: "campaign-1", recipientCount: 1 });
    expect(requests).toContainEqual({ existing: { where: { id: "campaign-1", organizationId: "org-1" }, select: { id: true, state: true } } });
    expect(requests).toContainEqual({ campaign: expect.objectContaining({ data: expect.objectContaining({ audience: { source: "contacts", ids: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"] } }) }) });
  });

  describe("personalization", () => {
    const contactIds = ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1", "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2"];
    const draft = (fallback?: string) => ({
      organizationId: "org-1", name: "Reminder", senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", approvalThreshold: 1000, contactIds,
      message: { kind: "template" as const, templateId: "welcome", language: "id", variables: { "1": { field: "name" as const, ...(fallback ? { fallback } : {}) }, "2": "Senin" } },
    });
    function repositoryFor(creations: Array<{ data: { recipients: { create: unknown } } }>) {
      return new PrismaCampaignDraftRepository({
        $transaction: async (callback: (transaction: unknown) => unknown) => callback({
          contact: { findMany: async () => [{ id: contactIds[0], phoneE164: "+628120000001", name: "Ari" }, { id: contactIds[1], phoneE164: "+628120000002", name: null }] },
          campaign: { create: async (request: never) => { creations.push(request); return { id: "campaign-1", organizationId: "org-1", name: "Reminder", senderId: "s", state: "DRAFT", approvalThreshold: 1000 }; } },
        }),
      } as never);
    }

    it("stores each recipient's own resolved values with the snapshot", async () => {
      const creations: Array<{ data: { recipients: { create: unknown } } }> = [];
      await repositoryFor(creations).createDraft(draft("Bapak/Ibu"));

      expect(creations[0]!.data.recipients.create).toEqual([
        { recipientId: contactIds[0], phoneE164: "+628120000001", variables: { "1": "Ari" } },
        { recipientId: contactIds[1], phoneE164: "+628120000002", variables: { "1": "Bapak/Ibu" } },
      ]);
    });

    it("refuses the draft and counts contacts without a name when there is no fallback", async () => {
      const creations: Array<{ data: { recipients: { create: unknown } } }> = [];

      await expect(repositoryFor(creations).createDraft(draft())).rejects.toThrow("1 of 2 contacts have no value");
      expect(creations).toEqual([]);
    });
  });

  describe("participant list audience", () => {
    const listId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    const input = (column: string) => ({
      organizationId: "org-1", name: "Undangan", senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", approvalThreshold: 1000, listIds: [listId],
      message: { kind: "template" as const, templateId: "undangan", language: "id", variables: { "1": { field: "name" as const }, "2": { field: "column" as const, column } } },
    });
    function harness(list: unknown) {
      const creations: Array<{ data: { audience: unknown; recipients: { create: unknown } } }> = [];
      const queries: unknown[] = [];
      const repository = new PrismaCampaignDraftRepository({
        $transaction: async (callback: (transaction: unknown) => unknown) => callback({
          participantList: { findFirst: async (query: unknown) => { queries.push(query); return list; } },
          campaign: { create: async (request: never) => { creations.push(request); return { id: "campaign-1", organizationId: "org-1", name: "Undangan", senderId: "s", state: "DRAFT", approvalThreshold: 1000 }; } },
        }),
      } as never);
      return { repository, creations, queries };
    }
    const list = { columns: ["Nama", "Pelatihan"], entries: [{ name: "Ari W.", values: { Nama: "Ari W.", Pelatihan: "Excel" }, contact: { id: "contact-1", phoneE164: "+628120000001", name: "Ari" } }] };

    it("uses the list's own name and columns for each participant", async () => {
      const { repository, creations, queries } = harness(list);
      await repository.createDraft(input("Pelatihan"));

      expect(creations[0]!.data.audience).toEqual({ source: "lists", ids: [listId] });
      expect(creations[0]!.data.recipients.create).toEqual([{ recipientId: "contact-1", phoneE164: "+628120000001", variables: { "1": "Ari W.", "2": "Excel" } }]);
      expect(queries[0]).toMatchObject({ where: { id: listId, organizationId: "org-1" } });
    });

    it("refuses an unknown column and a list from another organization", async () => {
      await expect(harness(list).repository.createDraft(input("Tempat"))).rejects.toThrow("Tempat");
      await expect(harness(null).repository.createDraft(input("Pelatihan"))).rejects.toThrow("not found");
    });
  });
});
