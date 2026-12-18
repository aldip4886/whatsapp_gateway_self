import { describe, expect, it } from "vitest";
import { createWhatsAppSendProcessor } from "../../src/workers/whatsapp-send-processor.js";
import { MetaCloudApiError } from "../../src/adapters/whatsapp/meta-cloud-api.js";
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

  it("settles a rate-limited message on the last attempt, unless Meta says when to retry", async () => {
    const attempt = async (error: Error, isLastAttempt: boolean) => {
      const outcomes: Array<{ status: string }> = [];
      const processor = createWhatsAppSendProcessor(
        { send: async () => { throw error; }, normalizeStatus: () => [], normalizeReplies: () => [], normalizeAccountEvents: () => [], normalizeInboundMessages: () => [], normalizeMarketingPreferences: () => [] },
        { record: async (outcome) => { outcomes.push(outcome); } },
      );
      const isRetried = await processor(job, { isLastAttempt }).then(() => false, () => true);
      return [outcomes[0]!.status, isRetried];
    };
    const limited = new MetaCloudApiError(400, "limited", undefined, 131056);
    await expect(attempt(limited, false)).resolves.toEqual(["RETRYABLE", true]);
    await expect(attempt(limited, true)).resolves.toEqual(["FAILED", false]);
    await expect(attempt(new MetaCloudApiError(429, "limited", 1_000), true)).resolves.toEqual(["RETRYABLE", true]);
  });

  it("rethrows transient failures so BullMQ can retry", async () => {
    const processor = createWhatsAppSendProcessor(
      { send: async () => { throw new Error("network timeout"); }, normalizeStatus: () => [], normalizeReplies: () => [], normalizeAccountEvents: () => [], normalizeInboundMessages: () => [], normalizeMarketingPreferences: () => [] },
      { record: async () => {} },
    );
    await expect(processor(job)).rejects.toThrow("network timeout");
  });
});
