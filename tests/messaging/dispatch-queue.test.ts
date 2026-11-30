import { describe, expect, it } from "vitest";
import { InMemoryDispatchQueue } from "../../src/adapters/queue/dispatch-queue.js";
import type { DispatchJob } from "../../src/modules/messaging/domain/types.js";

const job: DispatchJob = {
  campaignId: "campaign-1",
  organizationId: "org-1",
  senderId: "sender-1",
  recipientSnapshotId: "snapshot-1",
  recipientId: "contact-1",
  phoneE164: "+628120000001",
  message: { kind: "text", body: "Hello" },
  idempotencyKey: "campaign-1:snapshot-1",
};

describe("InMemoryDispatchQueue", () => {
  it("does not enqueue the same logical send twice", async () => {
    const queue = new InMemoryDispatchQueue();

    await expect(queue.enqueue(job)).resolves.toEqual({ enqueued: true, idempotencyKey: job.idempotencyKey });
    await expect(queue.enqueue(job)).resolves.toEqual({ enqueued: false, idempotencyKey: job.idempotencyKey });
    expect(queue.list()).toHaveLength(1);
  });
});
