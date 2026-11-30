import type { DispatchJob } from "../../modules/messaging/domain/types.js";

export type EnqueueResult = { enqueued: boolean; idempotencyKey: string };

export interface DispatchQueue {
  enqueue(job: DispatchJob): Promise<EnqueueResult>;
}

/** Deterministic queue adapter for local development and application tests. */
export class InMemoryDispatchQueue implements DispatchQueue {
  private readonly jobs = new Map<string, DispatchJob>();

  async enqueue(job: DispatchJob): Promise<EnqueueResult> {
    const enqueued = !this.jobs.has(job.idempotencyKey);
    if (enqueued) this.jobs.set(job.idempotencyKey, job);
    return { enqueued, idempotencyKey: job.idempotencyKey };
  }

  list(): readonly DispatchJob[] {
    return [...this.jobs.values()];
  }
}
