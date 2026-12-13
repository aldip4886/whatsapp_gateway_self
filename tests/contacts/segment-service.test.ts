import { describe, expect, it } from "vitest";
import { SegmentService } from "../../src/modules/contacts/application/segment-service.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const manager: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] };

describe("SegmentService", () => {
  it("creates a normalized saved segment with one or more tag or group rules", async () => {
    const writes: unknown[] = [];
    const service = new SegmentService({
      create: async (input) => { writes.push(input); return { id: "segment-1", ...input }; },
      replace: async () => { throw new Error("not expected"); },
      list: async () => { throw new Error("not expected"); },
    });

    await expect(service.create(manager, {
      name: "  Webinar Aktif ",
      match: "ALL",
      tagIds: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"],
      groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
    })).resolves.toMatchObject({ key: "webinar aktif", match: "ALL" });
    expect(writes).toEqual([{
      organizationId: "org-1",
      name: "Webinar Aktif",
      key: "webinar aktif",
      match: "ALL",
      tagIds: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"],
      groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
      fieldRules: [],
    }]);
  });

  it("audits saved segment creation", async () => {
    const events: unknown[] = [];
    const service = new SegmentService(
      { create: async (input) => ({ id: "segment-1", ...input }), replace: async () => { throw new Error("not expected"); }, list: async () => { throw new Error("not expected"); } },
      { record: async (event) => { events.push(event); } },
    );

    await service.create(manager, { name: "Webinar", match: "ANY", tagIds: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"] });
    expect(events).toEqual([expect.objectContaining({ type: "contact.segment.created", organizationId: "org-1" })]);
  });

  it("replaces an existing saved segment rule set and audits the change", async () => {
    const writes: unknown[] = [];
    const events: unknown[] = [];
    const service = new SegmentService(
      {
        create: async () => { throw new Error("not expected"); },
        replace: async (input) => { writes.push(input); return { ...input }; },
        list: async () => { throw new Error("not expected"); },
      },
      { record: async (event) => { events.push(event); } },
    );

    await expect(service.update(manager, "segment-1", {
      name: " Webinar 2027 ",
      match: "ANY",
      groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
    })).resolves.toMatchObject({ key: "webinar 2027", match: "ANY" });
    expect(writes).toEqual([{
      id: "segment-1",
      organizationId: "org-1",
      name: "Webinar 2027",
      key: "webinar 2027",
      match: "ANY",
      tagIds: [],
      groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
      fieldRules: [],
    }]);
    expect(events).toEqual([expect.objectContaining({ type: "contact.segment.updated", organizationId: "org-1" })]);
  });

  it("lists saved segments only within the authorized organization", async () => {
    let organizationId: string | undefined;
    const service = new SegmentService({
      create: async () => { throw new Error("not expected"); },
      replace: async () => { throw new Error("not expected"); },
      list: async (id) => { organizationId = id; return [{ id: "segment-1", organizationId: id, name: "Webinar", key: "webinar", match: "ANY", tagIds: [], groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"], fieldRules: [] }]; },
    });

    await expect(service.list(manager)).resolves.toHaveLength(1);
    expect(organizationId).toBe("org-1");
  });

  it("normalizes contact-field rules so a segment can use them without tags or groups", async () => {
    const writes: unknown[] = [];
    const service = new SegmentService({
      create: async (input) => { writes.push(input); return { id: "segment-1", ...input }; },
      replace: async () => { throw new Error("not expected"); },
      list: async () => { throw new Error("not expected"); },
    });

    await service.create(manager, {
      name: "Jakarta numbers",
      match: "ALL",
      fieldRules: [
        { field: "phoneE164", operator: "STARTS_WITH", value: " +6221 " },
        { field: "name", operator: "CONTAINS", value: "  Budi   Santoso " },
      ],
    });
    expect(writes).toEqual([expect.objectContaining({
      tagIds: [],
      groupIds: [],
      fieldRules: [
        { field: "phoneE164", operator: "STARTS_WITH", value: "+6221" },
        { field: "name", operator: "CONTAINS", value: "Budi Santoso" },
      ],
    })]);
  });

  it.each([
    [{ field: "email", operator: "EQUALS", value: "a@b.c" }, "Segment field must be name or phoneE164."],
    [{ field: "name", operator: "REGEX", value: "x" }, "Segment field operator must be EQUALS, STARTS_WITH, or CONTAINS."],
    [{ field: "name", operator: "EQUALS", value: "   " }, "Segment field value must contain between 1 and 100 characters."],
    [{ field: "phoneE164", operator: "STARTS_WITH", value: "62-21" }, "Phone field values must contain only digits with an optional leading +."],
  ])("rejects an invalid contact-field rule %o", async (rule, message) => {
    const service = new SegmentService({
      create: async () => { throw new Error("not expected"); },
      replace: async () => { throw new Error("not expected"); },
      list: async () => { throw new Error("not expected"); },
    });

    await expect(service.create(manager, { name: "Invalid", match: "ANY", fieldRules: [rule as never] })).rejects.toThrow(message);
  });

  it("rejects duplicate or excessive contact-field rules", async () => {
    const service = new SegmentService({
      create: async () => { throw new Error("not expected"); },
      replace: async () => { throw new Error("not expected"); },
      list: async () => { throw new Error("not expected"); },
    });
    const rule = { field: "name", operator: "EQUALS", value: "Budi" } as const;

    await expect(service.create(manager, { name: "Dupes", match: "ANY", fieldRules: [rule, { ...rule, value: " budi " }] })).rejects.toThrow("Segment rules cannot contain duplicate field rules.");
    await expect(service.create(manager, { name: "Many", match: "ANY", fieldRules: Array.from({ length: 21 }, (_, i) => ({ ...rule, value: `Budi ${i}` })) })).rejects.toThrow("Segment can select at most 20 field rules.");
  });
});
