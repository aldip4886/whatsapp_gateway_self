import { Queue, type ConnectionOptions } from "bullmq";
import type { WebhookQueue } from "../../modules/webhooks/domain/types.js";
import type { QueueSummary } from "../../platform/queue-operations.js";
import { bullMqJobId } from "./bullmq-dispatch-queue.js";

export const WEBHOOK_PROCESSING_QUEUE = "webhook-processing";

export class BullMqWebhookQueue implements WebhookQueue {
  private readonly queue: Queue<{ eventId: string }>;

  constructor(connection: ConnectionOptions, queue?: Queue<{ eventId: string }>) {
    this.queue = queue ?? new Queue(WEBHOOK_PROCESSING_QUEUE, { connection });
  }

  async enqueue(eventId: string): Promise<void> {
    const existing = await this.queue.getJob(bullMqJobId(eventId));
    if (existing) {
      const state = await existing.getState();
      if (state !== "failed") return;
      await existing.remove();
    }
    await this.queue.add("process-webhook-event", { eventId }, {
      jobId: bullMqJobId(eventId),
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

  async inspect(): Promise<QueueSummary> {
    const [counts, failedJobs] = await Promise.all([
      this.queue.getJobCounts("waiting", "active", "delayed", "failed", "completed"),
      this.queue.getFailed(0, 9),
    ]);
    return {
      name: WEBHOOK_PROCESSING_QUEUE,
      counts: {
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        delayed: counts.delayed ?? 0,
        failed: counts.failed ?? 0,
        completed: counts.completed ?? 0,
      },
      recentFailures: failedJobs.map((job) => ({
        jobId: job.id ?? "unknown",
        attemptsMade: job.attemptsMade,
        reason: job.failedReason.slice(0, 300).replace(/Bearer\s+\S+/gi, "Bearer [redacted]"),
      })),
    };
  }
}
