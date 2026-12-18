import type { OutboundMessage } from "../../messaging/domain/types.js";

/** WhatsApp accepts free-form messages for 24 hours after the customer last wrote. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1_000;

export const MAX_REPLY_LENGTH = 4_096;

/** A reply that waited longer, for example while the worker was off, is not sent: its moment has passed. */
export const MAX_REPLY_AGE_MS = 60 * 60 * 1_000;

export type ReplyMessage = Extract<OutboundMessage, { kind: "text" | "template" }>;

/**
 * QUEUED waits for the worker. SENDING was handed to Meta and has no answer yet.
 * UNKNOWN may or may not have reached the customer, so it is never sent again by itself.
 */
export type ReplyStatus = "QUEUED" | "SENDING" | "UNKNOWN" | "SENT" | "DELIVERED" | "READ" | "FAILED";

/** Why the gateway itself did not send a reply. Meta's refusals are stored as Meta's numeric code. */
export type ReplyBlock = "WINDOW_CLOSED" | "EXPIRED" | "NO_PHONE_NUMBER" | "OPTED_OUT" | "NO_MARKETING_CONSENT" | "TEMPLATE_UNAVAILABLE" | "SENDER_UNAVAILABLE" | "RATE_LIMITED" | "REJECTED";

export function replyWindowClosesAt(lastInboundAt: Date | null): Date | null {
  return lastInboundAt && new Date(lastInboundAt.getTime() + REPLY_WINDOW_MS);
}

export function isReplyWindowOpen(lastInboundAt: Date | null, now: Date): boolean {
  const closesAt = replyWindowClosesAt(lastInboundAt);
  return closesAt !== null && now < closesAt;
}

export type ConversationReply = {
  id: string;
  kind: "TEXT" | "TEMPLATE";
  /** What the customer sees; null when a template's body is not known. */
  text: string | null;
  templateName: string | null;
  status: ReplyStatus;
  /** A ReplyBlock or Meta's numeric error code; null unless FAILED. */
  failureCode: string | null;
  author: { id: string; name: string | null };
  occurredAt: Date;
};

/** Everything needed to decide about and send one reply, read at the time of sending. */
export type ReplyTarget = {
  organizationId: string;
  senderId: string;
  providerPhoneNumberId: string;
  isSenderActive: boolean;
  contact: { id: string; phoneE164: string } | null;
  lastInboundAt: Date | null;
};

export type NewReply = {
  conversationId: string;
  organizationId: string;
  /** Chosen by the client; the same key always means the same reply. */
  key: string;
  authorId: string;
  message: ReplyMessage;
  text: string | null;
};

export interface ReplyStore {
  findTarget(organizationId: string, conversationId: string): Promise<ReplyTarget | null>;
  /** An earlier reply with this key. `conflict`: it was a different message. */
  findRepeated(reply: Pick<NewReply, "conversationId" | "organizationId" | "key" | "message">): Promise<{ kind: "existing"; reply: ConversationReply } | { kind: "conflict" } | null>;
  create(reply: NewReply): Promise<{ kind: "created" | "existing"; reply: ConversationReply } | { kind: "conflict" }>;
}

export interface ReplyQueue {
  /** Safe to repeat: a reply that is already queued or sent is not sent again. */
  enqueue(replyId: string): Promise<void>;
}

export interface ReplyDeliveryStore {
  load(replyId: string): Promise<{ message: ReplyMessage; target: ReplyTarget; createdAt: Date } | null>;
  /** Moves QUEUED to SENDING; only one caller succeeds. */
  claim(replyId: string): Promise<boolean>;
  /** Back to QUEUED, when Meta certainly did not accept the message. */
  release(replyId: string): Promise<void>;
  markSent(replyId: string, providerMessageId: string): Promise<void>;
  markUnknown(replyId: string): Promise<void>;
  markFailed(replyId: string, failureCode: string): Promise<void>;
  /** Replies that are still QUEUED although they were created or released before the given time. */
  listWaiting(before: Date, limit: number): Promise<readonly string[]>;
  /** Turns replies left in SENDING by a stopped worker into UNKNOWN. Returns how many. */
  markInterrupted(before: Date): Promise<number>;
}
