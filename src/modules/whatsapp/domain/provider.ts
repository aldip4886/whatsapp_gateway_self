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

export type NormalizedReplyEvent = {
  providerMessageId: string;
  providerReplyId: string;
  occurredAt: Date;
};

/** Webhook fields that describe the WABA or its phone numbers rather than a message. */
export const ACCOUNT_EVENT_FIELDS = ["account_update", "account_review_update", "phone_number_quality_update"] as const;

export type AccountEventField = (typeof ACCOUNT_EVENT_FIELDS)[number];

export type NormalizedAccountEvent = {
  providerAccountId: string;
  field: AccountEventField;
  event: string;
  occurredAt: Date;
  details: Record<string, unknown>;
};

export interface WhatsAppProvider {
  send(message: ProviderOutboundMessage): Promise<ProviderSendResult>;
  normalizeStatus(payload: unknown): readonly NormalizedStatusEvent[];
  normalizeReplies(payload: unknown): readonly NormalizedReplyEvent[];
  normalizeAccountEvents(payload: unknown): readonly NormalizedAccountEvent[];
}
