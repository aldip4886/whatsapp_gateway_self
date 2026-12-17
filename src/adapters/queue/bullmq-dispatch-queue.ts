import { Queue, type ConnectionOptions } from "bullmq";
import type { DispatchJob } from "../../modules/messaging/domain/types.js";
import type { DispatchQueue, EnqueueResult } from "./dispatch-queue.js";
import type { QueueSummary } from "../../platform/queue-operations.js";

export const CAMPAIGN_DISPATCH_QUEUE = "campaign-dispatch";

/**
 * BullMQ rejects custom job IDs that contain ":" (its Redis key separator).
 * Percent-encoding keeps every key distinct and leaves plain IDs unchanged.
 */
export function bullMqJobId(key: string): string {
  return encodeURIComponent(key);
}

export function dispatchJobOptions(job: DispatchJob) {
  return {
    jobId: bullMqJobId(job.idempotencyKey),
    attempts: 4,
    backoff: { type: "exponential" as const, delay: 5_000 },
    removeOnComplete: false,
    removeOnFail: false,
  };
}

export class BullMqDispatchQueue implements DispatchQueue {
  private readonly queue: Queue<DispatchJob>;
  private readonly queueName: string;

  constructor(connection: ConnectionOptions, queueName = CAMPAIGN_DISPATCH_QUEUE) {
    this.queueName = queueName;
    this.queue = new Queue<DispatchJob>(queueName, { connection });
  }

  async enqueue(job: DispatchJob): Promise<EnqueueResult> {
    const existing = await this.queue.getJob(bullMqJobId(job.idempotencyKey));
    if (existing) return { enqueued: false, idempotencyKey: job.idempotencyKey };
    const added = await this.queue.add("dispatch-recipient", job, dispatchJobOptions(job));
    return { enqueued: Boolean(added), idempotencyKey: job.idempotencyKey };
  }

  async isQueued(idempotencyKey: string): Promise<boolean> {
    return Boolean(await this.queue.getJob(bullMqJobId(idempotencyKey)));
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
      name: this.queueName,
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
