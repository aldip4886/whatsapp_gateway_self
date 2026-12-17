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

  it("accepts a template only after catalog validation", async () => {
    let created: unknown;
    let validated: unknown;
    const service = new CampaignAuthoringService(
      { createDraft: async (input) => { created = input; return { id: "campaign-1", organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 1, approvalThreshold: input.approvalThreshold }; } },
      { record: async () => {} },
      1_000,
      senderId,
      { validateForDispatch: async (input) => { validated = input; return { id: "template-1", organizationId: "org-1", providerTemplateId: "welcome_v2", language: "id", category: "UTILITY" as const, status: "APPROVED" as const, variables: ["firstName"] }; } },
    );

    await expect(service.createDraft(context, {
      name: "Welcome",
      senderId,
      contactIds: [contactId],
      message: { kind: "template", templateId: "welcome_v2", language: "id", variables: { firstName: "Ari" } },
    })).resolves.toMatchObject({ id: "campaign-1" });
    expect(created).toMatchObject({ message: { kind: "template", templateId: "welcome_v2" } });
    expect(validated).toMatchObject({ templateId: "welcome_v2", language: "id" });
  });

  it("stores the catalog parameter format on a template message", async () => {
    let created: { message?: unknown } = {};
    const service = new CampaignAuthoringService(
      { createDraft: async (input) => { created = input; return { id: "campaign-1", organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 1, approvalThreshold: input.approvalThreshold }; } },
      { record: async () => {} },
      1_000,
      senderId,
      { validateForDispatch: async () => ({ id: "template-1", organizationId: "org-1", providerTemplateId: "welcome_v2", language: "id", category: "UTILITY" as const, status: "APPROVED" as const, parameterFormat: "NAMED" as const, variables: ["first_name"] }) },
    );

    await service.createDraft(context, {
      name: "Welcome",
      senderId,
      contactIds: [contactId],
      message: { kind: "template", templateId: "welcome_v2", language: "id", variables: { first_name: "Ari" } },
    });
    expect(created.message).toEqual({ kind: "template", templateId: "welcome_v2", language: "id", variables: { first_name: "Ari" }, parameterFormat: "NAMED" });
  });

  it("accepts a tag audience and leaves recipient resolution to the repository", async () => {
    const created: unknown[] = [];
    const tagId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
    const service = new CampaignAuthoringService(
      { createDraft: async (input) => { created.push(input); return { id: "campaign-1", organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 1, approvalThreshold: input.approvalThreshold }; } },
      { record: async () => {} },
      1_000,
      senderId,
    );

    await expect(service.createDraft(context, {
      name: "Tag audience",
      senderId,
      contactIds: [],
      tagIds: [tagId],
      message: { kind: "text", body: "Hello" },
    } as never)).resolves.toMatchObject({ id: "campaign-1" });
    expect(created).toEqual([expect.objectContaining({ tagIds: [tagId] })]);
  });

  it("accepts a group audience", async () => {
    const created: unknown[] = [];
    const groupId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
    const service = new CampaignAuthoringService(
      { createDraft: async (input) => { created.push(input); return { id: "campaign-1", organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 1, approvalThreshold: input.approvalThreshold }; } },
      { record: async () => {} }, 1_000, senderId,
    );
    await expect(service.createDraft(context, { name: "Group audience", senderId, contactIds: [], groupIds: [groupId], message: { kind: "text", body: "Hello" } } as never)).resolves.toMatchObject({ id: "campaign-1" });
    expect(created).toEqual([expect.objectContaining({ groupIds: [groupId] })]);
  });

  it("accepts a saved segment audience", async () => {
    const created: unknown[] = [];
    const segmentId = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
    const service = new CampaignAuthoringService(
      { createDraft: async (input) => { created.push(input); return { id: "campaign-1", organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 1, approvalThreshold: input.approvalThreshold }; } },
      { record: async () => {} }, 1_000, senderId,
    );
    await expect(service.createDraft(context, { name: "Saved segment", senderId, segmentIds: [segmentId], message: { kind: "text", body: "Hello" } })).resolves.toMatchObject({ id: "campaign-1" });
    expect(created).toEqual([expect.objectContaining({ segmentIds: [segmentId] })]);
  });

  it("updates a draft and audits its replacement audience snapshot", async () => {
    const writes: unknown[] = [];
    const events: unknown[] = [];
    const service = new CampaignAuthoringService(
      {
        createDraft: async () => { throw new Error("not expected"); },
        updateDraft: async (id, input) => { writes.push({ id, input }); return { id, organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 2, approvalThreshold: input.approvalThreshold }; },
      },
      { record: async (event) => { events.push(event); } }, 1_000, senderId,
    );

    await expect(service.updateDraft(context, "campaign-1", {
      name: "Updated audience",
      senderId,
      groupIds: ["dddddddd-dddd-dddd-dddd-dddddddddddd"],
      message: { kind: "text", body: "Updated" },
    })).resolves.toMatchObject({ id: "campaign-1", recipientCount: 2 });
    expect(writes).toEqual([expect.objectContaining({ id: "campaign-1", input: expect.objectContaining({ groupIds: ["dddddddd-dddd-dddd-dddd-dddddddddddd"] }) })]);
    expect(events).toEqual([
      expect.objectContaining({ type: "campaign.draft.updated" }),
      expect.objectContaining({ type: "campaign.audience.snapshotted", payload: expect.objectContaining({ recipientCount: 2 }) }),
    ]);
  });

  describe("personalized templates", () => {
    const template = { id: "template-1", organizationId: "org-1", providerTemplateId: "welcome", language: "id", category: "UTILITY" as const, status: "APPROVED" as const, variables: ["1", "2"], body: "Halo {{1}}, pelatihan {{2}}." };
    const message = { kind: "template" as const, templateId: "welcome", language: "id", variables: { "1": { field: "name" as const, fallback: "Bapak/Ibu" }, "2": "Excel" } };
    function createService(contacts: Array<{ name: string | null; eligible?: boolean }> = []) {
      const validated: unknown[] = [];
      const created: unknown[] = [];
      const service = new CampaignAuthoringService(
        {
          createDraft: async (input) => { created.push(input.message); return { id: "campaign-1", organizationId: "org-1", name: input.name, senderId: input.senderId, state: "DRAFT" as const, recipientCount: 1, approvalThreshold: input.approvalThreshold }; },
          listAudience: async () => contacts.map((contact) => ({ eligible: true, ...contact })),
        },
        { record: async () => {} }, 1_000, senderId,
        { validateForDispatch: async (input) => { validated.push(input.variables); return template; } },
      );
      return { service, validated, created };
    }

    it("validates the template with string values and keeps the contact field in the draft", async () => {
      const { service, validated, created } = createService();

      await service.createDraft(context, { name: "Welcome", senderId, contactIds: [contactId], message });

      expect(validated).toEqual([{ "1": "Bapak/Ibu", "2": "Excel" }]);
      expect(created).toEqual([message]);
    });

    it("previews real recipients, including one without a name", async () => {
      const { service } = createService([{ name: "Ari" }, { name: "Budi" }, { name: "Citra" }, { name: null }]);

      await expect(service.previewRecipients(context, { contactIds: [contactId], message })).resolves.toEqual({
        recipientCount: 4,
        missingCount: 0,
        ineligibleCount: 0,
        samples: [
          { name: null, rendered: "Halo Bapak/Ibu, pelatihan Excel." },
          { name: "Ari", rendered: "Halo Ari, pelatihan Excel." },
          { name: "Budi", rendered: "Halo Budi, pelatihan Excel." },
        ],
      });
    });

    it("counts recipients the draft would refuse", async () => {
      const { service } = createService([{ name: "Ari" }, { name: null }]);
      const noFallback = { ...message, variables: { ...message.variables, "1": { field: "name" as const } } };

      await expect(service.previewRecipients(context, { contactIds: [contactId], message: noFallback })).resolves.toMatchObject({ recipientCount: 2, missingCount: 1, samples: [{ name: null, rendered: "Halo {{1}}, pelatihan Excel." }, { name: "Ari" }] });
    });

    it("counts recipients who cannot be messaged for lack of consent", async () => {
      const { service } = createService([{ name: "Ari", eligible: true }, { name: "Budi", eligible: false }]);

      await expect(service.previewRecipients(context, { contactIds: [contactId], message })).resolves.toMatchObject({ recipientCount: 2, ineligibleCount: 1 });
    });

    it("allows list columns only with exactly one participant list", async () => {
      const { service } = createService();
      const withColumn = { ...message, variables: { ...message.variables, "2": { field: "column" as const, column: "Pelatihan" } } };
      const draft = { name: "Undangan", senderId, message: withColumn };

      await expect(service.createDraft(context, { ...draft, contactIds: [contactId] })).rejects.toThrow("participant list");
      await expect(service.createDraft(context, { ...draft, listIds: [contactId, senderId] })).rejects.toThrow("one participant list");
      await expect(service.createDraft(context, { ...draft, listIds: [contactId] })).resolves.toMatchObject({ id: "campaign-1" });
    });

    it("requires permission to write campaigns", async () => {
      await expect(createService().service.previewRecipients({ ...context, roles: ["ANALYST"] }, { contactIds: [contactId], message })).rejects.toThrow("Permission denied");
    });
  });
});
