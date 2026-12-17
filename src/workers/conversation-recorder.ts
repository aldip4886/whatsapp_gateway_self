import type { InboundMessageStore } from "../modules/conversations/domain/conversation.js";
import type { NormalizedInboundMessage } from "../modules/whatsapp/domain/provider.js";
import type { StoredWebhookEvent } from "./webhook-processing-worker.js";

/** Stores the messages of a webhook. Message text must never reach a log or a queue error. */
export class ConversationRecorder {
  constructor(private readonly store: InboundMessageStore) {}

  async record(webhook: StoredWebhookEvent, messages: readonly NormalizedInboundMessage[]): Promise<void> {
    for (const message of messages) {
      const result = await this.storeSafely(message);
      if (result === "unknown_sender" || result === "unidentified") {
        console.info(JSON.stringify({ event: "webhook_message_unmatched", webhookEventId: webhook.id, reason: result }));
      }
    }
  }

  private async storeSafely(message: NormalizedInboundMessage) {
    try {
      return await this.store.storeInbound(message);
    } catch (error) {
      // A database error can quote the values it was given, so only its type is passed on.
      const { code, name } = error as { code?: unknown; name?: unknown };
      throw new Error(`Storing a conversation message failed (${String(code ?? name ?? "unknown error")}).`);
    }
  }
}
