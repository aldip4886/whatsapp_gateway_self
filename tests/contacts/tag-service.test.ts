import { describe, expect, it } from "vitest";
import { TagService } from "../../src/modules/contacts/application/tag-service.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const manager: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] };

describe("TagService", () => {
  it("assigns a normalized tag inside the caller organization", async () => {
    const assignments: unknown[] = [];
    const service = new TagService({
      list: async () => [],
      assign: async (input) => {
        assignments.push(input);
        return { id: "tag-1", organizationId: input.organizationId, name: input.name, key: input.key };
      },
    });

    await expect(service.assign(manager, "contact-1", "  Pelanggan Baru  ")).resolves.toMatchObject({ name: "Pelanggan Baru", key: "pelanggan baru" });
    expect(assignments).toEqual([{ organizationId: "org-1", contactId: "contact-1", name: "Pelanggan Baru", key: "pelanggan baru" }]);
  });

  it("rejects blank tags and callers without contact write permission", async () => {
    const service = new TagService({
      list: async () => [], assign: async () => { throw new Error("not expected"); } });

    await expect(service.assign(manager, "contact-1", "  ")).rejects.toThrow("Tag name");
    await expect(service.assign({ ...manager, roles: ["ANALYST"] }, "contact-1", "Pelanggan Baru")).rejects.toThrow("Permission denied: contact:write");
  });

  it("audits a tag assignment", async () => {
    const events: unknown[] = [];
    const service = new TagService(
      { list: async () => [], assign: async (input) => ({ id: "tag-1", organizationId: input.organizationId, name: input.name, key: input.key }) },
      { record: async (event) => { events.push(event); } },
    );

    await service.assign(manager, "contact-1", "Pelanggan Baru");
    expect(events).toEqual([expect.objectContaining({ type: "contact.tag.assigned", organizationId: "org-1" })]);
  });

  it("lists tags of the caller organization for readers", async () => {
    let organizationId: string | undefined;
    const service = new TagService({
      list: async (id) => { organizationId = id; return [{ id: "tag-1", organizationId: id, name: "VIP", key: "vip" }]; },
      assign: async () => { throw new Error("not expected"); },
    });

    await expect(service.list({ userId: "user-2", organizationId: "org-1", roles: ["ANALYST"] })).resolves.toEqual([{ id: "tag-1", organizationId: "org-1", name: "VIP", key: "vip" }]);
    expect(organizationId).toBe("org-1");
    await expect(service.list({ userId: "u", organizationId: "org-1", roles: [] })).rejects.toThrow("Permission denied");
  });
});
