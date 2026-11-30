import { Worker, type ConnectionOptions, type Job } from "bullmq";
import { WEBHOOK_PROCESSING_QUEUE } from "../adapters/queue/bullmq-webhook-queue.js";

export type StoredWebhookEvent = { id: string; provider: string; payload: unknown; processedAt: Date | null };

export interface ProcessableWebhookEventStore {
  get(eventId: string): Promise<StoredWebhookEvent | null>;
  markProcessed(eventId: string): Promise<void>;
}

export type WebhookEventProcessor = (event: StoredWebhookEvent) => Promise<void>;

export function createWebhookProcessingWorker(
  connection: ConnectionOptions,
  store: ProcessableWebhookEventStore,
  processor: WebhookEventProcessor,
  concurrency = 5,
): Worker<{ eventId: string }> {
  return new Worker<{ eventId: string }>(WEBHOOK_PROCESSING_QUEUE, async (job: Job<{ eventId: string }>) => {
    const event = await store.get(job.data.eventId);
    if (!event || event.processedAt) return;
    await processor(event);
    await store.markProcessed(event.id);
  }, { connection, concurrency });
}
