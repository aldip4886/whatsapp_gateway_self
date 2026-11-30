import type { NormalizedWebhookEvent, WebhookAcceptance, WebhookEventStore, WebhookQueue } from "../domain/types.js";

export type WebhookIntakeDependencies = { events: WebhookEventStore; queue: WebhookQueue };

export class WebhookIntake {
  constructor(private readonly dependencies: WebhookIntakeDependencies) {}

  async accept(event: NormalizedWebhookEvent): Promise<WebhookAcceptance> {
    const result = await this.dependencies.events.insertIfNew(event);
    if (!result.inserted) return { accepted: false, eventId: result.eventId };
    await this.dependencies.queue.enqueue(result.eventId);
    return { accepted: true, eventId: result.eventId };
  }
}
