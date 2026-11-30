import { classifyProviderError } from "../modules/messaging/application/error-classification.js";
import type { DispatchJob } from "../modules/messaging/domain/types.js";
import type { WhatsAppProvider } from "../modules/whatsapp/domain/provider.js";

export type MessageOutcome = {
  idempotencyKey: string;
  status: "SENT" | "FAILED";
  providerMessageId?: string;
  failureClass?: ReturnType<typeof classifyProviderError>;
  errorReason?: string;
};

export interface MessageOutcomeStore {
  record(outcome: MessageOutcome): Promise<void>;
}

export function createWhatsAppSendProcessor(provider: WhatsAppProvider, outcomes: MessageOutcomeStore) {
  return async (job: DispatchJob): Promise<void> => {
    try {
      const result = await provider.send({
        senderPhoneId: job.senderId,
        recipientPhoneE164: job.phoneE164,
        message: job.message,
      });
      await outcomes.record({ idempotencyKey: job.idempotencyKey, status: "SENT", providerMessageId: result.providerMessageId });
    } catch (error) {
      const failureClass = classifyProviderError(error);
      if (failureClass === "TRANSIENT" || failureClass === "PROVIDER_LIMIT") throw error;
      await outcomes.record({
        idempotencyKey: job.idempotencyKey,
        status: "FAILED",
        failureClass,
        errorReason: error instanceof Error ? error.message : "Provider send failed.",
      });
    }
  };
}
