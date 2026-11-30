import { describe, expect, it } from "vitest";
import { WEBHOOK_PROCESSING_QUEUE } from "../../src/adapters/queue/bullmq-webhook-queue.js";
import { createWebhookProcessingWorker } from "../../src/workers/webhook-processing-worker.js";

describe("webhook processing worker", () => {
  it("is configured for the webhook processing queue", () => {
    expect(WEBHOOK_PROCESSING_QUEUE).toBe("webhook-processing");
    expect(createWebhookProcessingWorker).toBeTypeOf("function");
  });
});
