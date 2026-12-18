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
  /** Meta's numeric error code. */
  errorCode?: number;
};

export type NormalizedReplyEvent = {
  providerMessageId: string;
  providerReplyId: string;
  occurredAt: Date;
};

export type InboundMessageKind = "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT" | "STICKER" | "UNSUPPORTED";

export type InboundContent = {
  kind: InboundMessageKind;
  /** Meta's own type name, such as `location` for an UNSUPPORTED message. */
  providerType: string;
  media?: { providerMediaId: string; mimeType?: string; fileName?: string; caption?: string };
};

/** A message from a contact. Meta can leave out the phone number and send only a user ID. */
export type NormalizedInboundMessage = {
  providerPhoneNumberId: string;
  providerMessageId: string;
  phoneE164?: string;
  /** Meta's business-scoped user ID. */
  providerUserId?: string;
  /** The name the contact chose in WhatsApp. */
  profileName?: string;
  content: InboundContent;
  /** Typed text or the label of a pressed button. */
  text?: string;
  repliedToProviderMessageId?: string;
  occurredAt: Date;
};

/** A contact's marketing choice in WhatsApp's own settings. */
export type NormalizedMarketingPreference = {
  providerPhoneNumberId: string;
  phoneE164?: string;
  providerUserId?: string;
  value: "STOP" | "RESUME";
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
  normalizeInboundMessages(payload: unknown): readonly NormalizedInboundMessage[];
  normalizeMarketingPreferences(payload: unknown): readonly NormalizedMarketingPreference[];
  normalizeAccountEvents(payload: unknown): readonly NormalizedAccountEvent[];
}
