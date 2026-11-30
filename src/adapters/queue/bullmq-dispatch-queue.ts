import { Queue, type ConnectionOptions } from "bullmq";
import type { DispatchJob } from "../../modules/messaging/domain/types.js";
import type { DispatchQueue, EnqueueResult } from "./dispatch-queue.js";

export const CAMPAIGN_DISPATCH_QUEUE = "campaign-dispatch";

export function dispatchJobOptions(job: DispatchJob) {
  return {
    jobId: job.idempotencyKey,
    attempts: 4,
    backoff: { type: "exponential" as const, delay: 5_000 },
    removeOnComplete: false,
    removeOnFail: false,
  };
}

export class BullMqDispatchQueue implements DispatchQueue {
  private readonly queue: Queue<DispatchJob>;

  constructor(connection: ConnectionOptions, queueName = CAMPAIGN_DISPATCH_QUEUE) {
    this.queue = new Queue<DispatchJob>(queueName, { connection });
  }

  async enqueue(job: DispatchJob): Promise<EnqueueResult> {
    const existing = await this.queue.getJob(job.idempotencyKey);
    if (existing) return { enqueued: false, idempotencyKey: job.idempotencyKey };
    const added = await this.queue.add("dispatch-recipient", job, dispatchJobOptions(job));
    return { enqueued: Boolean(added), idempotencyKey: job.idempotencyKey };
  }

  async close(): Promise<void> {
    await this.queue.close();
  }

  async ping(): Promise<void> {
    await this.queue.getJobCounts();
  }
}
