import { describe, expect, it } from "vitest";
import { bullMqJobId, dispatchJobOptions } from "../../src/adapters/queue/bullmq-dispatch-queue.js";
import type { DispatchJob } from "../../src/modules/messaging/domain/types.js";

const job: DispatchJob = {
  campaignId: "campaign-1", organizationId: "org-1", senderId: "sender-1",
  recipientSnapshotId: "snapshot-1", recipientId: "contact-1", phoneE164: "+628120000001",
  message: { kind: "text", body: "Hello" }, idempotencyKey: "campaign-1:snapshot-1",
};

describe("BullMQ dispatch options", () => {
  it("derives the durable job ID from the logical send and retries boundedly", () => {
    expect(dispatchJobOptions(job)).toMatchObject({ jobId: bullMqJobId(job.idempotencyKey), attempts: 4, backoff: { type: "exponential", delay: 5000 } });
  });

  it("never puts a colon in the job ID, which BullMQ rejects as a custom ID", () => {
    expect(dispatchJobOptions(job).jobId).not.toContain(":");
  });

  it("keeps distinct idempotency keys distinct after encoding", () => {
    const keys = ["a:b", "a%3Ab", "a_b", "a-b", "a:b:c"];
    expect(new Set(keys.map(bullMqJobId)).size).toBe(keys.length);
  });
});
