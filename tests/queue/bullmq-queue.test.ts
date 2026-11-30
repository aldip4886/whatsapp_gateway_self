import { describe, expect, it } from "vitest";
import { dispatchJobOptions } from "../../src/adapters/queue/bullmq-dispatch-queue.js";
import type { DispatchJob } from "../../src/modules/messaging/domain/types.js";

const job: DispatchJob = {
  campaignId: "campaign-1", organizationId: "org-1", senderId: "sender-1",
  recipientSnapshotId: "snapshot-1", recipientId: "contact-1", phoneE164: "+628120000001",
  message: { kind: "text", body: "Hello" }, idempotencyKey: "campaign-1:snapshot-1",
};

describe("BullMQ dispatch options", () => {
  it("uses the logical send as the durable job ID and retries boundedly", () => {
    expect(dispatchJobOptions(job)).toMatchObject({ jobId: job.idempotencyKey, attempts: 4, backoff: { type: "exponential", delay: 5000 } });
  });
});
