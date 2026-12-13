import { describe, expect, it } from "vitest";
import { registerSender, type SenderRegistry } from "../../src/modules/whatsapp/application/sender-registration.js";

const phone = { id: "222", displayPhoneNumber: "+62 812-0000-0000", verifiedName: "Toko Maju" };
const input = { organizationName: "Toko Maju", businessAccountId: "1001", phoneNumberId: "222" };

function registry(overrides: Partial<SenderRegistry> = {}): SenderRegistry & { saved: unknown[] } {
  const saved: unknown[] = [];
  return {
    saved,
    findSenderOrganization: async () => null,
    save: async (record) => { saved.push(record); return { senderId: "sender-uuid", organizationId: "org-1" }; },
    listOtherActiveSenders: async () => [],
    ...overrides,
  };
}

describe("registerSender", () => {
  it("checks the number with Meta, then saves it under the organization", async () => {
    const store = registry();
    let looked: unknown;

    const result = await registerSender(input, { lookup: async (request) => { looked = request; return phone; }, registry: store });

    expect(looked).toEqual({ businessAccountId: "1001", phoneNumberId: "222" });
    expect(store.saved).toEqual([{ organizationName: "Toko Maju", businessAccountId: "1001", phoneNumberId: "222", displayName: "Toko Maju" }]);
    expect(result).toEqual({ senderId: "sender-uuid", organizationId: "org-1", phone, otherActiveSenders: [] });
  });

  it("saves nothing when Meta does not confirm the number", async () => {
    const store = registry();

    await expect(registerSender(input, { lookup: async () => { throw new Error("not in account"); }, registry: store })).rejects.toThrow("not in account");
    expect(store.saved).toEqual([]);
  });

  it("refuses a number already registered to another organization", async () => {
    const store = registry({ findSenderOrganization: async () => "Other Org" });

    await expect(registerSender(input, { lookup: async () => phone, registry: store }))
      .rejects.toThrow('Phone number ID 222 is already registered to organization "Other Org".');
    expect(store.saved).toEqual([]);
  });

  it("reports other active senders because the deployment expects one", async () => {
    const store = registry({ listOtherActiveSenders: async () => [{ id: "dev", providerPhoneNumberId: "dev-phone-number" }] });

    const result = await registerSender(input, { lookup: async () => phone, registry: store });

    expect(result.otherActiveSenders).toEqual([{ id: "dev", providerPhoneNumberId: "dev-phone-number" }]);
  });

  it.each([
    [{ ...input, organizationName: " " }, "Organization name is required."],
    [{ ...input, businessAccountId: "abc" }, "WhatsApp Business Account ID must be numeric."],
    [{ ...input, phoneNumberId: "+62812" }, "Phone number ID must be numeric"],
  ])("validates input before calling Meta", async (bad, message) => {
    let called = false;
    await expect(registerSender(bad, { lookup: async () => { called = true; return phone; }, registry: registry() })).rejects.toThrow(message);
    expect(called).toBe(false);
  });
});
