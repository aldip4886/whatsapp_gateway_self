import type { WebhookEventStore, NormalizedWebhookEvent } from "../../modules/webhooks/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaWebhookEventStore implements WebhookEventStore {
  constructor(private readonly database: DatabaseClient) {}

  async insertIfNew(event: NormalizedWebhookEvent) {
    try {
      const stored = await this.database.webhookEvent.create({
        data: { provider: event.provider, providerEventId: event.providerEventId, payload: event.payload as object },
      });
      return { inserted: true, eventId: stored.id };
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error;
      const existing = await this.database.webhookEvent.findUnique({ where: { providerEventId: event.providerEventId } });
      if (!existing) throw error;
      return { inserted: false, eventId: existing.id };
    }
  }

  async get(eventId: string): Promise<{ id: string; provider: string; payload: unknown; processedAt: Date | null } | null> {
    const event = await this.database.webhookEvent.findUnique({ where: { id: eventId } });
    return event ? { id: event.id, provider: event.provider, payload: event.payload, processedAt: event.processedAt } : null;
  }

  async markProcessed(eventId: string): Promise<void> {
    await this.database.webhookEvent.update({ where: { id: eventId }, data: { processedAt: new Date() } });
  }
}
