import { Worker, type ConnectionOptions, type Job } from "bullmq";
import type { DispatchJob } from "../modules/messaging/domain/types.js";
import { CAMPAIGN_DISPATCH_QUEUE } from "../adapters/queue/bullmq-dispatch-queue.js";

export type DispatchJobProcessor = (job: DispatchJob) => Promise<void>;

export function createCampaignDispatchWorker(
  connection: ConnectionOptions,
  processor: DispatchJobProcessor,
  concurrency = 5,
): Worker<DispatchJob> {
  return new Worker<DispatchJob>(
    CAMPAIGN_DISPATCH_QUEUE,
    async (job: Job<DispatchJob>) => processor(job.data),
    { connection, concurrency },
  );
}
