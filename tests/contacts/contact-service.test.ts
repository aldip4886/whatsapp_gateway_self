import { describe, expect, it } from "vitest";
import { ContactService } from "../../src/modules/contacts/application/contact-service.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const manager: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] };

describe("ContactService", () => {
  it("normalizes and creates a contact in the caller organization", async () => {
    const created: unknown[] = [];
    const service = new ContactService({
      findByPhone: async () => null,
      create: async (input) => {
        created.push(input);
        return { id: "contact-1", ...input, createdAt: new Date(), updatedAt: new Date() };
      },
    });

    await service.create(manager, { phone: "+62 812-0000-0001", name: "Ari" });
    expect(created[0]).toMatchObject({ organizationId: "org-1", phoneE164: "+6281200000001" });
  });

  it("returns an existing contact instead of creating a duplicate", async () => {
    const existing = { id: "contact-1", organizationId: "org-1", phoneE164: "+6281200000001", createdAt: new Date(), updatedAt: new Date() };
    let creates = 0;
    const service = new ContactService({ findByPhone: async () => existing, create: async () => { creates += 1; return existing; } });

    await expect(service.create(manager, { phone: existing.phoneE164 })).resolves.toEqual(existing);
    expect(creates).toBe(0);
  });

  it("requires contact write permission", async () => {
    const service = new ContactService({ findByPhone: async () => null, create: async () => { throw new Error("not expected"); } });
    await expect(service.create({ ...manager, roles: ["ANALYST"] }, { phone: "+628120000001" })).rejects.toThrow("Permission denied");
  });
});
