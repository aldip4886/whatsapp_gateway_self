import { describe, expect, it, vi } from "vitest";
import { BullMqWebhookQueue, WEBHOOK_PROCESSING_QUEUE } from "../../src/adapters/queue/bullmq-webhook-queue.js";

describe("webhook queue", () => {
  it("uses a dedicated durable queue name", () => {
    expect(WEBHOOK_PROCESSING_QUEUE).toBe("webhook-processing");
  });

  it("replaces an exhausted failed job when a provider retry re-enqueues the event", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const add = vi.fn().mockResolvedValue(undefined);
    const queue = {
      getJob: vi.fn().mockResolvedValue({ getState: async () => "failed", remove }),
      add,
    };
    const webhookQueue = new BullMqWebhookQueue({} as never, queue as never);

    await webhookQueue.enqueue("event-1");

    expect(remove).toHaveBeenCalledOnce();
    expect(add).toHaveBeenCalledWith("process-webhook-event", { eventId: "event-1" }, expect.objectContaining({ jobId: "event-1", attempts: 4 }));
  });
});
