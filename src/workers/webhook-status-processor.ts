import type { MessageSendStatus } from "@prisma/client";
import type { DatabaseClient } from "../adapters/database/prisma-client.js";
import type { MetaCloudApi } from "../adapters/whatsapp/meta-cloud-api.js";
import type { NormalizedStatusEvent } from "../modules/whatsapp/domain/provider.js";
import type { StoredWebhookEvent } from "./webhook-processing-worker.js";
import { completeCampaignIfSettled } from "./campaign-completion.js";
import { recordAccountEvents } from "./account-event-recorder.js";
import { recordOptOuts } from "./opt-out-recorder.js";
import { REPLY_CALLBACK_PREFIX } from "./reply-sender.js";
import type { ConversationRecorder } from "./conversation-recorder.js";

const priorStatuses: Record<NormalizedStatusEvent["status"], MessageSendStatus[]> = {
  SENT: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT"],
  DELIVERED: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT"],
  READ: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT", "DELIVERED"],
  FAILED: ["SENDING", "UNKNOWN", "RETRYABLE", "SENT"],
};

export interface ReplyStatusStore {
  /** Returns false when the message is not a reply. */
  recordStatus(event: NormalizedStatusEvent, replyId: string | undefined): Promise<boolean>;
}

const REPLY_CALLBACK = new RegExp(`^${REPLY_CALLBACK_PREFIX}([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$`);

export function createWebhookStatusProcessor(
  provider: MetaCloudApi,
  database: DatabaseClient,
  conversations: Pick<ConversationRecorder, "record">,
  replyStatuses: ReplyStatusStore,
) {
  return async (event: StoredWebhookEvent): Promise<void> => {
    if (event.provider !== "whatsapp") throw new Error(`Unsupported webhook provider: ${event.provider}.`);

    const messages = provider.normalizeInboundMessages(event.payload);
    // First, so that a later failure in the same webhook cannot delay an opt-out.
    const optOutRequests = await recordOptOuts(
      database,
      event,
      messages,
      provider.normalizeMarketingPreferences(event.payload),
    );

    // Before the statuses: one that is still unknown fails the webhook until a later attempt.
    if (messages.length > 0) await conversations.record(event, messages);

    const statuses = provider.normalizeStatus(event.payload);
    const replies = provider.normalizeReplies(event.payload);
    const accountEvents = provider.normalizeAccountEvents(event.payload);
    if (statuses.length === 0 && replies.length === 0 && accountEvents.length === 0 && messages.length === 0 && optOutRequests === 0) {
      console.info(JSON.stringify({
        event: "webhook_event_ignored",
        provider: event.provider,
        webhookEventId: event.id,
        reason: "no_recognized_status_updates",
      }));
      return;
    }
    if (accountEvents.length > 0) await recordAccountEvents(database, event, accountEvents);
    for (const status of statuses) {
      const replyId = status.callbackData?.match(REPLY_CALLBACK)?.[1];
      if (replyId) {
        // A reply that is gone was removed by the retention period.
        await replyStatuses.recordStatus(status, replyId);
        continue;
      }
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
        if (!knownOutcome && await replyStatuses.recordStatus(status, undefined)) continue;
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

    for (const reply of replies) {
      const outcome = await database.messageSendOutcome.findFirst({
        where: { providerMessageId: reply.providerMessageId },
        select: { organizationId: true, campaignId: true, recipientSnapshotId: true },
      });
      if (!outcome) {
        console.info(JSON.stringify({
          event: "webhook_reply_unmatched",
          provider: event.provider,
          webhookEventId: event.id,
          providerMessageId: reply.providerMessageId,
          providerReplyId: reply.providerReplyId,
        }));
        continue;
      }
      await database.campaignReply.createMany({
        data: [{
          organizationId: outcome.organizationId,
          campaignId: outcome.campaignId,
          recipientSnapshotId: outcome.recipientSnapshotId,
          outboundProviderMessageId: reply.providerMessageId,
          providerReplyId: reply.providerReplyId,
          occurredAt: reply.occurredAt,
        }],
        skipDuplicates: true,
      });
      console.info(JSON.stringify({
        event: "campaign_reply_reconciled",
        provider: event.provider,
        webhookEventId: event.id,
        campaignId: outcome.campaignId,
        recipientSnapshotId: outcome.recipientSnapshotId,
        providerMessageId: reply.providerMessageId,
        providerReplyId: reply.providerReplyId,
      }));
    }
  };
}
