import type { NormalizedWebhookEvent, WebhookAcceptance, WebhookEventStore, WebhookQueue } from "../domain/types.js";

export type WebhookIntakeDependencies = { events: WebhookEventStore; queue: WebhookQueue };

export class WebhookIntake {
  constructor(private readonly dependencies: WebhookIntakeDependencies) {}

  async accept(event: NormalizedWebhookEvent): Promise<WebhookAcceptance> {
    const result = await this.dependencies.events.insertIfNew(event);
    // A prior request may have persisted the event but failed before it reached
    // the queue. Re-enqueue duplicates so provider retries can recover that gap.
    await this.dependencies.queue.enqueue(result.eventId);
    return { accepted: result.inserted, eventId: result.eventId };
  }
}
