import type { Prisma } from "@prisma/client";
import type { DatabaseClient } from "../adapters/database/prisma-client.js";
import type { NormalizedAccountEvent } from "../modules/whatsapp/domain/provider.js";
import type { StoredWebhookEvent } from "./webhook-processing-worker.js";

/**
 * Stores account-level webhook changes for every registered WABA they name.
 * `sequence` is the event's position in the webhook, so a redelivered or
 * retried webhook inserts nothing new.
 */
export async function recordAccountEvents(
  database: DatabaseClient,
  webhook: StoredWebhookEvent,
  events: readonly NormalizedAccountEvent[],
): Promise<void> {
  const providerAccountIds = [...new Set(events.map((event) => event.providerAccountId))];
  const wabas = await database.whatsAppBusinessAccount.findMany({
    where: { providerAccountId: { in: providerAccountIds } },
    select: { id: true, organizationId: true, providerAccountId: true },
  });

  const rows: Prisma.WhatsAppAccountEventCreateManyInput[] = [];
  events.forEach((event, sequence) => {
    const matches = wabas.filter((waba) => waba.providerAccountId === event.providerAccountId);
    if (matches.length === 0) {
      console.info(JSON.stringify({
        event: "webhook_account_event_unmatched",
        provider: webhook.provider,
        webhookEventId: webhook.id,
        providerAccountId: event.providerAccountId,
        field: event.field,
        accountEvent: event.event,
      }));
      return;
    }
    for (const waba of matches) {
      rows.push({
        organizationId: waba.organizationId,
        wabaId: waba.id,
        webhookEventId: webhook.id,
        sequence,
        field: event.field,
        event: event.event,
        details: event.details as Prisma.InputJsonObject,
        occurredAt: event.occurredAt,
      });
    }
  });
  if (rows.length === 0) return;

  await database.whatsAppAccountEvent.createMany({ data: rows, skipDuplicates: true });
  for (const row of rows) {
    console.warn(JSON.stringify({
      event: "whatsapp_account_event",
      webhookEventId: webhook.id,
      organizationId: row.organizationId,
      wabaId: row.wabaId,
      field: row.field,
      accountEvent: row.event,
    }));
  }
}
