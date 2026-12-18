import { classifyProviderError } from "../modules/messaging/application/error-classification.js";
import type { DispatchJob } from "../modules/messaging/domain/types.js";
import type { WhatsAppProvider } from "../modules/whatsapp/domain/provider.js";

export type MessageOutcome = {
  idempotencyKey: string;
  status: "SENDING" | "UNKNOWN" | "RETRYABLE" | "CANCELLED" | "SENT" | "DELIVERED" | "READ" | "FAILED";
  providerMessageId?: string;
  failureClass?: ReturnType<typeof classifyProviderError>;
  errorReason?: string;
};

export interface MessageOutcomeStore {
  record(outcome: MessageOutcome, job: DispatchJob): Promise<void>;
}

export function createWhatsAppSendProcessor(provider: WhatsAppProvider, outcomes: MessageOutcomeStore) {
  return async (job: DispatchJob, { isLastAttempt = false }: { isLastAttempt?: boolean } = {}): Promise<void> => {
    let result: Awaited<ReturnType<WhatsAppProvider["send"]>>;
    try {
      result = await provider.send({
        senderPhoneId: job.senderId,
        recipientPhoneE164: job.phoneE164,
        message: job.message,
        callbackData: job.idempotencyKey,
      });
    } catch (error) {
      const failureClass = classifyProviderError(error);
      // With a retry time the queue pauses and does not use up an attempt.
      const isRetried = !isLastAttempt || (error as { retryAfterMs?: number }).retryAfterMs !== undefined;
      if (failureClass === "PROVIDER_LIMIT" && isRetried) {
        await outcomes.record({ idempotencyKey: job.idempotencyKey, status: "RETRYABLE", failureClass, errorReason: error instanceof Error ? error.message : "Provider rate limit." }, job);
        throw error;
      }
      if (failureClass === "TRANSIENT") {
        await outcomes.record({ idempotencyKey: job.idempotencyKey, status: "UNKNOWN", failureClass, errorReason: error instanceof Error ? error.message : "Provider result is unknown." }, job);
        throw error;
      }
      await outcomes.record({
        idempotencyKey: job.idempotencyKey,
        status: "FAILED",
        failureClass,
        errorReason: error instanceof Error ? error.message : "Provider send failed.",
      }, job);
      return;
    }

    await outcomes.record({ idempotencyKey: job.idempotencyKey, status: "SENT", providerMessageId: result.providerMessageId }, job);
  };
}
