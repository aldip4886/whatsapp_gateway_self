import { describe, expect, it } from "vitest";
import { createWhatsAppSendProcessor } from "../../src/workers/whatsapp-send-processor.js";
import type { DispatchJob } from "../../src/modules/messaging/domain/types.js";

const job: DispatchJob = {
  campaignId: "campaign-1", organizationId: "org-1", senderId: "sender-1",
  recipientSnapshotId: "snapshot-1", recipientId: "contact-1", phoneE164: "+628120000001",
  message: { kind: "text", body: "Hello" }, idempotencyKey: "campaign-1:snapshot-1",
};

describe("WhatsApp send processor", () => {
  it("records successful provider sends", async () => {
    const outcomes: unknown[] = [];
    const processor = createWhatsAppSendProcessor(
      { send: async () => ({ providerMessageId: "wamid.1" }), normalizeStatus: () => [], normalizeReplies: () => [], normalizeAccountEvents: () => [], normalizeInboundMessages: () => [], normalizeMarketingPreferences: () => [] },
      { record: async (outcome) => { outcomes.push(outcome); } },
    );
    await processor(job);
    expect(outcomes).toEqual([{ idempotencyKey: job.idempotencyKey, status: "SENT", providerMessageId: "wamid.1" }]);
  });

  it("records permanent failures without retrying them", async () => {
    const outcomes: unknown[] = [];
    const processor = createWhatsAppSendProcessor(
      { send: async () => { throw new Error("invalid template"); }, normalizeStatus: () => [], normalizeReplies: () => [], normalizeAccountEvents: () => [], normalizeInboundMessages: () => [], normalizeMarketingPreferences: () => [] },
      { record: async (outcome) => { outcomes.push(outcome); } },
    );
    await processor(job);
    expect(outcomes).toMatchObject([{ idempotencyKey: job.idempotencyKey, status: "FAILED", failureClass: "VALIDATION" }]);
  });

  it("rethrows transient failures so BullMQ can retry", async () => {
    const processor = createWhatsAppSendProcessor(
      { send: async () => { throw new Error("network timeout"); }, normalizeStatus: () => [], normalizeReplies: () => [], normalizeAccountEvents: () => [], normalizeInboundMessages: () => [], normalizeMarketingPreferences: () => [] },
      { record: async () => {} },
    );
    await expect(processor(job)).rejects.toThrow("network timeout");
  });
});
