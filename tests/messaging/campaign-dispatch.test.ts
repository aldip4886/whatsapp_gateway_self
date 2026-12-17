import { describe, expect, it } from "vitest";
import { CampaignDispatch, type CampaignDispatchDependencies } from "../../src/modules/messaging/application/campaign-dispatch.js";
import type { DispatchCommand, DispatchJob } from "../../src/modules/messaging/domain/types.js";

function createHarness(overrides: Partial<CampaignDispatchDependencies> = {}) {
  const jobs: DispatchJob[] = [];
  const auditEvents: string[] = [];
  const suppressed = new Set<string>();

  const dependencies: CampaignDispatchDependencies = {
    eligibility: {
      isSuppressed: async ({ recipientId }) => suppressed.has(recipientId),
    },
    queue: {
      enqueue: async (job) => {
        jobs.push(job);
      },
    },
    audit: {
      record: async (event) => {
        auditEvents.push(event.type);
      },
    },
    ...overrides,
  };

  return { dispatch: new CampaignDispatch(dependencies), jobs, auditEvents, suppressed };
}

const command: DispatchCommand = {
  campaignId: "campaign-1",
  organizationId: "org-1",
  senderId: "sender-1",
  approvalThreshold: 1_000,
  approved: true,
  message: { kind: "template", templateId: "welcome", language: "id", variables: { name: "Ari" } },
  recipients: [
    { recipientSnapshotId: "campaign-recipient-1", recipientId: "contact-1", phoneE164: "+628120000001" },
    { recipientSnapshotId: "campaign-recipient-2", recipientId: "contact-2", phoneE164: "+628120000002" },
  ],
};

describe("CampaignDispatch", () => {
  it("queues one idempotent job per eligible recipient and records the dispatch", async () => {
    const harness = createHarness();

    const result = await harness.dispatch.dispatch(command);

    expect(result).toEqual({ campaignId: "campaign-1", queued: 2, suppressed: 0 });
    expect(harness.jobs).toHaveLength(2);
    expect(harness.jobs[0]).toMatchObject({ recipientId: "contact-1", recipientSnapshotId: "campaign-recipient-1", idempotencyKey: "campaign-1:campaign-recipient-1" });
    expect(harness.jobs[1]).toMatchObject({ recipientId: "contact-2", recipientSnapshotId: "campaign-recipient-2", idempotencyKey: "campaign-1:campaign-recipient-2" });
    expect(harness.auditEvents).toEqual(["campaign.dispatch.queued"]);
  });

  it("rechecks suppression immediately before queueing", async () => {
    const harness = createHarness();
    harness.suppressed.add("contact-2");

    const result = await harness.dispatch.dispatch(command);

    expect(result).toEqual({ campaignId: "campaign-1", queued: 1, suppressed: 1 });
    expect(harness.jobs.map((job) => job.recipientId)).toEqual(["contact-1"]);
  });

  it("suppresses a snapshotted recipient when consent changes before dispatch", async () => {
    const harness = createHarness({
      eligibility: { isSuppressed: async ({ recipientId }) => recipientId === "contact-2" },
    });

    await expect(harness.dispatch.dispatch(command)).resolves.toEqual({ campaignId: "campaign-1", queued: 1, suppressed: 1 });
    expect(harness.jobs.map((job) => job.recipientId)).toEqual(["contact-1"]);
  });

  it("requires approval above the configured threshold", async () => {
    const harness = createHarness();

    await expect(
      harness.dispatch.dispatch({ ...command, approvalThreshold: 1, approved: false }),
    ).rejects.toMatchObject({ code: "CAMPAIGN_APPROVAL_REQUIRED" });
    expect(harness.jobs).toHaveLength(0);
  });

  it("keeps the same idempotency keys when a dispatch is retried", async () => {
    const harness = createHarness();

    await harness.dispatch.dispatch(command);
    await harness.dispatch.dispatch(command);

    expect(harness.jobs.map((job) => job.idempotencyKey)).toEqual([
      "campaign-1:campaign-recipient-1",
      "campaign-1:campaign-recipient-2",
      "campaign-1:campaign-recipient-1",
      "campaign-1:campaign-recipient-2",
    ]);
  });

  it("rejects duplicate recipient snapshots before queueing", async () => {
    const harness = createHarness();

    await expect(
      harness.dispatch.dispatch({
        ...command,
        recipients: [command.recipients[0]!, command.recipients[0]!],
      }),
    ).rejects.toMatchObject({ code: "DUPLICATE_RECIPIENT_SNAPSHOT" });
    expect(harness.jobs).toHaveLength(0);
  });

  it("counts a recipient queued by an interrupted start even after they opt out", async () => {
    const enqueued: string[] = [];
    const dispatch = new CampaignDispatch({
      eligibility: { isSuppressed: async ({ recipientId }) => recipientId !== "contact-3" },
      queue: {
        enqueue: async (job) => { enqueued.push(job.recipientId); },
        isQueued: async (idempotencyKey) => idempotencyKey === "campaign-1:snapshot-1",
      },
      audit: { record: async () => {} },
    });

    // contact-1 already has a job, so it will settle and must be part of the total.
    await expect(dispatch.dispatch({
      campaignId: "campaign-1", organizationId: "org-1", senderId: "sender-1", approvalThreshold: 1000, approved: false,
      message: { kind: "text", body: "Hello" },
      recipients: ["1", "2", "3"].map((n) => ({ recipientSnapshotId: `snapshot-${n}`, recipientId: `contact-${n}`, phoneE164: `+62812000000${n}` })),
    })).resolves.toEqual({ campaignId: "campaign-1", queued: 2, suppressed: 1 });
    expect(enqueued).toEqual(["contact-3"]);
  });

  it("sends every recipient their own template values", async () => {
    const messages: unknown[] = [];
    const dispatch = new CampaignDispatch({
      eligibility: { isSuppressed: async () => false },
      queue: { enqueue: async (job) => { messages.push(job.message); } },
      audit: { record: async () => {} },
    });

    await dispatch.dispatch({
      campaignId: "campaign-1", organizationId: "org-1", senderId: "sender-1", approvalThreshold: 1000, approved: false,
      message: { kind: "template", templateId: "welcome", language: "id", variables: { day: "Senin" }, parameterFormat: "NAMED" },
      recipients: [["1", "Ari"], ["2", "Budi"]].map(([n, name]) => ({ recipientSnapshotId: `snapshot-${n}`, recipientId: `contact-${n}`, phoneE164: `+62812000000${n}`, variables: { first_name: name! } })),
    });

    expect(messages).toEqual(["Ari", "Budi"].map((name) => ({ kind: "template", templateId: "welcome", language: "id", variables: { day: "Senin", first_name: name }, parameterFormat: "NAMED" })));
  });
});
