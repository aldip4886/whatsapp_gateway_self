import { describe, expect, it } from "vitest";
import { CampaignAuthoringService } from "../../src/modules/campaigns/application/campaign-authoring.js";

const senderId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const contactId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const context = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const };

describe("CampaignAuthoringService", () => {
  it("accepts HTTPS media for a draft campaign", async () => {
    let created: unknown;
    const service = new CampaignAuthoringService(
      { createDraft: async (input) => { created = input; return { id: "campaign-1", organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 1, approvalThreshold: input.approvalThreshold }; } },
      { record: async () => {} },
      1_000,
      senderId,
    );

    await expect(service.createDraft(context, {
      name: "Terms update",
      senderId,
      contactIds: [contactId],
      message: { kind: "media", mediaType: "document", url: "https://cdn.example.test/terms.pdf", caption: "Terms", fileName: "terms.pdf" },
    })).resolves.toMatchObject({ id: "campaign-1" });
    expect(created).toMatchObject({ message: { kind: "media", mediaType: "document" } });
  });

  it("rejects media without an HTTPS URL", async () => {
    const service = new CampaignAuthoringService(
      { createDraft: async () => { throw new Error("not expected"); } },
      { record: async () => {} },
      1_000,
      senderId,
    );

    await expect(service.createDraft(context, {
      name: "Terms update",
      senderId,
      contactIds: [contactId],
      message: { kind: "media", mediaType: "document", url: "http://cdn.example.test/terms.pdf" },
    })).rejects.toThrow("HTTPS media URL");
  });
});
