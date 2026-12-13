import { describe, expect, it } from "vitest";
import { SenderDirectory } from "../../src/modules/whatsapp/application/sender-directory.js";

const sender = { id: "sender-1", displayName: "Toko Maju", providerPhoneNumberId: "1234567890" };

describe("SenderDirectory", () => {
  it("lists active senders of the caller's organization", async () => {
    let requestedOrganization: string | undefined;
    const directory = new SenderDirectory({ listActive: async (organizationId) => { requestedOrganization = organizationId; return [sender]; } });

    await expect(directory.listActive({ userId: "u", organizationId: "org-1", roles: ["ANALYST"] })).resolves.toEqual([sender]);
    expect(requestedOrganization).toBe("org-1");
  });

  it("requires campaign read permission", async () => {
    const directory = new SenderDirectory({ listActive: async () => [sender] });

    await expect(directory.listActive({ userId: "u", organizationId: "org-1", roles: [] })).rejects.toThrow("Permission denied");
  });
});
