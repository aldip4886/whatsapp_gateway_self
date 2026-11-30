import { describe, expect, it } from "vitest";
import { WEBHOOK_PROCESSING_QUEUE } from "../../src/adapters/queue/bullmq-webhook-queue.js";

describe("webhook queue", () => {
  it("uses a dedicated durable queue name", () => {
    expect(WEBHOOK_PROCESSING_QUEUE).toBe("webhook-processing");
  });
});
