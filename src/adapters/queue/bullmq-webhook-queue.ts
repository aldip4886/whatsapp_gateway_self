import { Queue, type ConnectionOptions } from "bullmq";
import type { WebhookQueue } from "../../modules/webhooks/domain/types.js";

export const WEBHOOK_PROCESSING_QUEUE = "webhook-processing";

export class BullMqWebhookQueue implements WebhookQueue {
  private readonly queue: Queue<{ eventId: string }>;

  constructor(connection: ConnectionOptions) {
    this.queue = new Queue(WEBHOOK_PROCESSING_QUEUE, { connection });
  }

  async enqueue(eventId: string): Promise<void> {
    await this.queue.add("process-webhook-event", { eventId }, {
      jobId: eventId,
      attempts: 4,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: false,
      removeOnFail: false,
    });
  }

  async close(): Promise<void> {
    await this.queue.close();
  }

  async ping(): Promise<void> {
    await this.queue.getJobCounts();
  }
}
