import type { OutboundMessage } from "../../messaging/domain/types.js";

export type ProviderOutboundMessage = {
  senderPhoneId: string;
  recipientPhoneE164: string;
  message: OutboundMessage;
  callbackData?: string;
};

export type ProviderSendResult = {
  providerMessageId: string;
};

export type NormalizedStatusEvent = {
  providerMessageId: string;
  status: "SENT" | "DELIVERED" | "READ" | "FAILED";
  occurredAt: Date;
  callbackData?: string;
  errorReason?: string;
};

export interface WhatsAppProvider {
  send(message: ProviderOutboundMessage): Promise<ProviderSendResult>;
  normalizeStatus(payload: unknown): readonly NormalizedStatusEvent[];
}
