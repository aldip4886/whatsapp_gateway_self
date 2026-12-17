import { describe, expect, it } from "vitest";
import { CampaignPreflight, type CampaignPreflightDependencies } from "../../src/modules/campaigns/application/campaign-preflight.js";
import type { CampaignForDispatch, CampaignRecipientSnapshot } from "../../src/modules/campaigns/domain/types.js";

const campaign: CampaignForDispatch = {
  id: "campaign-1",
  organizationId: "org-1",
  senderId: "sender-1",
  state: "DRAFT",
  approved: true,
  approvalThreshold: 1_000,
  message: { kind: "text", body: "Hello" },
};

const recipients: CampaignRecipientSnapshot[] = [
  { recipientSnapshotId: "snapshot-1", recipientId: "contact-1", phoneE164: "+628120000001" },
];

function createHarness(overrides: Partial<CampaignPreflightDependencies> = {}) {
  const dependencies: CampaignPreflightDependencies = {
    campaigns: { getForDispatch: async () => campaign },
    recipients: { list: async () => recipients },
    consent: { check: async () => ({ eligible: true }) },
    ...overrides,
  };
  return new CampaignPreflight(dependencies);
}

describe("CampaignPreflight", () => {
  it("returns a validated dispatch command", async () => {
    await expect(createHarness().validate("campaign-1")).resolves.toMatchObject({
      campaignId: "campaign-1",
      recipients,
    });
  });

  it("rejects campaigns that are not in a dispatchable state", async () => {
    const preflight = createHarness({
      campaigns: { getForDispatch: async () => ({ ...campaign, state: "RUNNING" }) },
    });

    await expect(preflight.validate("campaign-1")).rejects.toMatchObject({
      code: "CAMPAIGN_NOT_DISPATCHABLE",
    });
  });

  it("accepts a campaign while at least one recipient is still eligible", async () => {
    const two = [...recipients, { recipientSnapshotId: "snapshot-2", recipientId: "contact-2", phoneE164: "+628120000002" }];
    const preflight = createHarness({
      recipients: { list: async () => two },
      consent: { check: async ({ recipientId }) => recipientId === "contact-2" ? { eligible: true } : { eligible: false, reason: "SUPPRESSED" } },
    });

    await expect(preflight.validate("campaign-1")).resolves.toMatchObject({ recipients: two });
  });

  it("rejects a campaign without any eligible recipient", async () => {
    const preflight = createHarness({
      consent: { check: async () => ({ eligible: false, reason: "SUPPRESSED" }) },
    });

    await expect(preflight.validate("campaign-1")).rejects.toMatchObject({
      code: "CAMPAIGN_RECIPIENT_SUPPRESSED",
    });
  });

  it("requires approval for campaigns above the threshold", async () => {
    const preflight = createHarness({
      campaigns: {
        getForDispatch: async () => ({ ...campaign, approved: false, approvalThreshold: 0 }),
      },
    });

    await expect(preflight.validate("campaign-1")).rejects.toMatchObject({
      code: "CAMPAIGN_APPROVAL_REQUIRED",
    });
  });

  it("validates the campaign template in its selected language", async () => {
    let validated: unknown;
    const preflight = createHarness({
      campaigns: {
        getForDispatch: async () => ({
          ...campaign,
          message: { kind: "template" as const, templateId: "welcome_v2", language: "en", variables: { firstName: "Ari" } },
        }),
      },
      templates: { validateForDispatch: async (input) => { validated = input; throw new Error("stop after template validation"); } },
    });

    await expect(preflight.validate("campaign-1")).rejects.toMatchObject({ code: "CAMPAIGN_TEMPLATE_INVALID" });
    expect(validated).toMatchObject({ templateId: "welcome_v2", language: "en" });
  });

  it("rejects a template message whose parameter format no longer matches the catalog", async () => {
    const preflight = createHarness({
      campaigns: {
        getForDispatch: async () => ({
          ...campaign,
          message: { kind: "template" as const, templateId: "welcome_v2", language: "id", variables: { first_name: "Ari" } },
        }),
      },
      templates: { validateForDispatch: async () => ({ id: "template-1", organizationId: "org-1", providerTemplateId: "welcome_v2", language: "id", category: "UTILITY" as const, status: "APPROVED" as const, parameterFormat: "NAMED" as const, variables: ["first_name"] }) },
    });

    await expect(preflight.validate("campaign-1")).rejects.toMatchObject({ code: "CAMPAIGN_TEMPLATE_INVALID" });
  });

  it("rejects an unapproved template before it queues recipients", async () => {
    const preflight = createHarness({
      campaigns: {
        getForDispatch: async () => ({
          ...campaign,
          message: { kind: "template" as const, templateId: "welcome_v2", language: "id", variables: { firstName: "Ari" } },
        }),
      },
      templates: { validateForDispatch: async () => { throw new Error("Template is not approved for sending."); } },
    });

    await expect(preflight.validate("campaign-1")).rejects.toMatchObject({
      code: "CAMPAIGN_TEMPLATE_INVALID",
    });
  });

  describe("personalized templates", () => {
    const personalized = { ...campaign, message: { kind: "template" as const, templateId: "welcome", language: "id", variables: { "1": { field: "name" as const }, "2": "Excel" } } };
    const template = { id: "template-1", organizationId: "org-1", providerTemplateId: "welcome", language: "id", category: "UTILITY" as const, status: "APPROVED" as const, variables: ["1", "2"] };
    const stored = [
      { recipientSnapshotId: "snapshot-1", recipientId: "contact-1", phoneE164: "+628120000001", variables: { "1": "Ari" } },
      { recipientSnapshotId: "snapshot-2", recipientId: "contact-2", phoneE164: "+628120000002", variables: { "1": "Budi" } },
    ];

    it("validates complete values and passes each recipient's own values on", async () => {
      const validated: unknown[] = [];
      const preflight = createHarness({
        campaigns: { getForDispatch: async () => personalized },
        recipients: { list: async () => stored },
        templates: { validateForDispatch: async (input) => { validated.push(input.variables); return template; } },
      });

      await expect(preflight.validate("campaign-1")).resolves.toMatchObject({ message: { variables: { "2": "Excel" } }, recipients: stored });
      expect(validated).toEqual([{ "1": "Ari", "2": "Excel" }]);
    });

    it("rejects a campaign when any recipient lacks a stored value", async () => {
      const preflight = createHarness({
        campaigns: { getForDispatch: async () => personalized },
        recipients: { list: async () => [stored[0]!, { ...stored[1]!, variables: {} }] },
        templates: { validateForDispatch: async () => template },
      });

      await expect(preflight.validate("campaign-1")).rejects.toMatchObject({ code: "CAMPAIGN_TEMPLATE_INVALID" });
    });
  });
});
