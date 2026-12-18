import type { CampaignMessage } from "../../campaigns/domain/personalization.js";
import type { Assignee, ConversationStatus, ConversationView } from "./assignment.js";
import type { ConversationLabel, ConversationNote } from "./context.js";
import type { ConversationReply } from "./reply.js";
import type { InboundMessageKind, NormalizedInboundMessage } from "../../whatsapp/domain/provider.js";

export type InboundMediaDetails = { providerMediaId: string; mimeType?: string; fileName?: string };

export type StoredInboundMessage = {
  id: string;
  kind: InboundMessageKind;
  /** Meta's own type name, such as `location` for an UNSUPPORTED message. */
  providerType: string;
  /** Typed text, a button label, or a media caption. */
  text: string | null;
  media: InboundMediaDetails | null;
  occurredAt: Date;
};

export type CampaignMessageStatus = "SENDING" | "UNKNOWN" | "RETRYABLE" | "SENT" | "DELIVERED" | "READ" | "FAILED";

/** A campaign message as sent to one contact, with its status at the time of reading. */
export type CampaignThreadMessage = {
  id: string;
  status: CampaignMessageStatus;
  failureReason: string | null;
  occurredAt: Date;
  campaign: { id: string; name: string };
  /** The campaign message including this recipient's own values. */
  message: CampaignMessage;
  /** The catalog body of a template message, if it is known. */
  templateBody: string | null;
};

export type LastMessage = { direction: "INBOUND" | "OUTBOUND"; kind: InboundMessageKind | "TEMPLATE"; text: string | null; occurredAt: Date };

export type ConversationSummary = {
  id: string;
  senderId: string;
  /** Null while WhatsApp has shown only a user ID and no phone number. */
  contact: { id: string; phoneE164: string; name: string | null } | null;
  /** The name the customer chose in WhatsApp. */
  profileName: string | null;
  lastMessageAt: Date;
  /** When the customer last wrote; the 24-hour reply window starts here. */
  lastInboundAt: Date | null;
  /** Customer messages received so far; sent back to mark them as read. */
  inboundCount: number;
  unreadCount: number;
  lastMessage: LastMessage | null;
  status: ConversationStatus;
  assignee: Assignee | null;
  /** The customer's oldest message that no team reply has followed yet. */
  waitingSince: Date | null;
  /** The contact's tags; empty without a contact. */
  labels: readonly ConversationLabel[];
};

/** `memberId` is required for the `mine` view; `labelId` keeps conversations whose contact has that tag. */
export type ConversationListQuery = { page: number; limit: number; search?: string; view: ConversationView; memberId?: string; labelId?: string };

/** A position in a thread: messages before it are older, or equally old with a smaller ID. */
export type ThreadCursor = { occurredAt: Date; id: string };
export type ThreadQuery = { before?: ThreadCursor; limit: number };

export interface ConversationRepository {
  list(organizationId: string, query: ConversationListQuery): Promise<{ conversations: readonly ConversationSummary[]; total: number }>;
  find(organizationId: string, conversationId: string): Promise<ConversationSummary | null>;
  /** Never lowers the count, so an older page cannot make messages unread again. */
  markRead(organizationId: string, conversationId: string, count: number): Promise<void>;
  /** Replies of the team, newest first. */
  listReplies(conversationId: string, query: ThreadQuery): Promise<readonly ConversationReply[]>;
  /** Internal notes, newest first. */
  listNotes(conversationId: string, query: ThreadQuery): Promise<readonly ConversationNote[]>;
  /** Newest first. */
  listInbound(conversationId: string, query: ThreadQuery): Promise<readonly StoredInboundMessage[]>;
  /** Campaign messages handed to WhatsApp for this contact and sender, newest first. */
  listCampaignMessages(conversation: { organizationId: string; senderId: string; contactId: string }, query: ThreadQuery): Promise<readonly CampaignThreadMessage[]>;
}

/** `unidentified`: neither a phone number, a user ID, nor a reply to a known message. */
export type StoreInboundResult = "stored" | "duplicate" | "unknown_sender" | "unidentified";

export interface InboundMessageStore {
  storeInbound(message: NormalizedInboundMessage): Promise<StoreInboundResult>;
}

export type PurgeResult = { messages: number; replies: number; notes: number; conversations: number; webhookPayloads: number };
