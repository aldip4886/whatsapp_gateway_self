import type { MessageSendStatus } from "@prisma/client";
import type { DatabaseClient } from "../adapters/database/prisma-client.js";
import type { MetaCloudApi } from "../adapters/whatsapp/meta-cloud-api.js";
import type { NormalizedStatusEvent } from "../modules/whatsapp/domain/provider.js";
import type { StoredWebhookEvent } from "./webhook-processing-worker.js";
import { completeCampaignIfSettled } from "./campaign-completion.js";

const priorStatuses: Record<NormalizedStatusEvent["status"], MessageSendStatus[]> = {
  SENT: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT"],
  DELIVERED: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT"],
  READ: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT", "DELIVERED"],
  FAILED: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT"],
};

export function createWebhookStatusProcessor(provider: MetaCloudApi, database: DatabaseClient) {
  return async (event: StoredWebhookEvent): Promise<void> => {
    if (event.provider !== "whatsapp") throw new Error(`Unsupported webhook provider: ${event.provider}.`);

    const statuses = provider.normalizeStatus(event.payload);
    for (const status of statuses) {
      const result = await database.messageSendOutcome.updateMany({
        where: {
          OR: [
            { providerMessageId: status.providerMessageId },
            ...(status.callbackData ? [{ idempotencyKey: status.callbackData }] : []),
          ],
          status: { in: priorStatuses[status.status] },
        },
        data: {
          status: status.status,
          providerMessageId: status.providerMessageId,
          providerStatusAt: status.occurredAt,
          ...(status.errorReason ? { errorReason: status.errorReason } : {}),
        },
      });
      if (result.count === 0) {
        const knownOutcome = await database.messageSendOutcome.findFirst({
          where: {
            OR: [
              { providerMessageId: status.providerMessageId },
              ...(status.callbackData ? [{ idempotencyKey: status.callbackData }] : []),
            ],
          },
          select: { status: true },
        });
        if (!knownOutcome) throw new Error(`No send outcome found yet for provider message ${status.providerMessageId}.`);
      }
      const matchedOutcome = await database.messageSendOutcome.findFirst({
        where: {
          OR: [
            { providerMessageId: status.providerMessageId },
            ...(status.callbackData ? [{ idempotencyKey: status.callbackData }] : []),
          ],
        },
        select: { campaignId: true },
      });
      if (matchedOutcome) await completeCampaignIfSettled(database, matchedOutcome.campaignId);
    }
  };
}
