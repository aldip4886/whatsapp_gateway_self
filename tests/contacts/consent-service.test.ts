import { describe, expect, it } from "vitest";
import { ConsentService } from "../../src/modules/contacts/application/consent-service.js";

const manager = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const };
const contactId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const senderId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("ConsentService", () => {
  it("preserves opt-out history and audits the consent scope", async () => {
    const recorded: unknown[] = [];
    const audited: unknown[] = [];
    const service = new ConsentService(
      { record: async (input) => { recorded.push(input); return { id: "consent-1", recordedAt: new Date() }; } },
      { record: async (event) => { audited.push(event); } },
    );

    await service.record(manager, { contactId, senderId, status: "OPTED_OUT", source: "chat", scope: "service-updates" });

    expect(recorded[0]).toMatchObject({ organizationId: "org-1", contactId, status: "OPTED_OUT", scope: "service-updates" });
    expect(audited[0]).toMatchObject({ type: "consent.recorded", payload: { contactId, status: "OPTED_OUT" } });
  });
});
