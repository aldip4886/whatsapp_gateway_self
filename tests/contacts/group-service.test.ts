import { describe, expect, it } from "vitest";
import { GroupService } from "../../src/modules/contacts/application/group-service.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const manager: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] };

describe("GroupService", () => {
  it("adds a contact to a normalized organization group", async () => {
    const writes: unknown[] = [];
    const service = new GroupService({
      list: async () => [],
      addMember: async (input) => { writes.push(input); return { id: "group-1", organizationId: input.organizationId, name: input.name, key: input.key }; },
    });

    await expect(service.addMember(manager, "contact-1", "  Webinar Desember ")).resolves.toMatchObject({ key: "webinar desember" });
    expect(writes).toEqual([{ organizationId: "org-1", contactId: "contact-1", name: "Webinar Desember", key: "webinar desember" }]);
  });

  it("audits a group membership change", async () => {
    const events: unknown[] = [];
    const service = new GroupService(
      { list: async () => [], addMember: async (input) => ({ id: "group-1", organizationId: input.organizationId, name: input.name, key: input.key }) },
      { record: async (event) => { events.push(event); } },
    );

    await service.addMember(manager, "contact-1", "Webinar");
    expect(events).toEqual([expect.objectContaining({ type: "contact.group.member_added", organizationId: "org-1" })]);
  });

  it("lists groups of the caller organization for readers", async () => {
    let organizationId: string | undefined;
    const service = new GroupService({
      list: async (id) => { organizationId = id; return [{ id: "group-1", organizationId: id, name: "VIP", key: "vip" }]; },
      addMember: async () => { throw new Error("not expected"); },
    });

    await expect(service.list({ userId: "user-2", organizationId: "org-1", roles: ["ANALYST"] })).resolves.toEqual([{ id: "group-1", organizationId: "org-1", name: "VIP", key: "vip" }]);
    expect(organizationId).toBe("org-1");
    await expect(service.list({ userId: "u", organizationId: "org-1", roles: [] })).rejects.toThrow("Permission denied");
  });
});
