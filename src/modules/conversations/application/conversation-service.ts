import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { fixedMessage } from "../../campaigns/domain/personalization.js";
import { renderTemplatePreview } from "../../templates/application/template-preview.js";
import type { InboundMessageKind } from "../../whatsapp/domain/provider.js";
import type {
  CampaignMessageStatus,
  CampaignThreadMessage,
  ConversationRepository,
  ConversationSummary,
  InboundMediaDetails,
  StoredInboundMessage,
  ThreadCursor,
} from "../domain/conversation.js";

const DEFAULT_PAGE_SIZE = 25;
const DEFAULT_THREAD_SIZE = 50;
const MAX_LIMIT = 100;
const MAX_PAGE = 100_000;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type EntryContent = { text: string | null; templateName?: string; media?: { url: string; fileName?: string } };

export type ConversationEntry =
  | {
      id: string;
      direction: "INBOUND";
      kind: InboundMessageKind;
      providerType: string;
      text: string | null;
      media: InboundMediaDetails | null;
      occurredAt: Date;
    }
  | (EntryContent & {
      id: string;
      direction: "OUTBOUND";
      kind: "TEXT" | "TEMPLATE" | "IMAGE" | "VIDEO" | "DOCUMENT";
      status: CampaignMessageStatus;
      failureReason: string | null;
      campaign: { id: string; name: string };
      occurredAt: Date;
    });

export type ConversationPage = { conversations: readonly ConversationSummary[]; total: number; page: number; limit: number };
export type ConversationThread = { conversation: ConversationSummary; messages: readonly ConversationEntry[]; nextCursor: string | null };

/** Read access to stored conversations. */
export class ConversationService {
  constructor(private readonly repository: ConversationRepository) {}

  async list(context: AuthorizationContext, query: { page?: number; limit?: number }): Promise<ConversationPage> {
    requirePermission(context, "conversation:read");
    const page = query.page ?? 1;
    if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) throw new Error(`Invalid page: it must be between 1 and ${MAX_PAGE}.`);
    const limit = checkedLimit(query.limit ?? DEFAULT_PAGE_SIZE);
    return { ...await this.repository.list(context.organizationId, { page, limit }), page, limit };
  }

  /** One conversation with its newest messages; `nextCursor` as `before` continues with older ones. */
  async get(context: AuthorizationContext, conversationId: string, query: { before?: string; limit?: number }): Promise<ConversationThread> {
    requirePermission(context, "conversation:read");
    const limit = checkedLimit(query.limit ?? DEFAULT_THREAD_SIZE);
    const before = query.before === undefined ? undefined : decodeCursor(query.before);
    const conversation = UUID.test(conversationId) ? await this.repository.find(context.organizationId, conversationId) : null;
    if (!conversation) throw new Error("Conversation was not found.");

    // One more than asked from each source shows whether older messages remain.
    const threadQuery = { limit: limit + 1, ...(before ? { before } : {}) };
    const [inbound, campaignMessages] = await Promise.all([
      this.repository.listInbound(conversation.id, threadQuery),
      conversation.contact
        ? this.repository.listCampaignMessages({ organizationId: context.organizationId, senderId: conversation.senderId, contactId: conversation.contact.id }, threadQuery)
        : [],
    ]);
    const entries = [...inbound.map(inboundEntry), ...campaignMessages.map(campaignEntry)].sort(newestFirst);
    const messages = entries.slice(0, limit);
    const last = messages.at(-1);
    return { conversation, messages, nextCursor: entries.length > limit && last ? encodeCursor(last) : null };
  }
}

function checkedLimit(limit: number): number {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new Error(`Invalid limit: it must be between 1 and ${MAX_LIMIT}.`);
  return limit;
}

/** The same order as the repository: by time, then by ID. */
function newestFirst(left: ThreadCursor, right: ThreadCursor): number {
  const byTime = right.occurredAt.getTime() - left.occurredAt.getTime();
  if (byTime !== 0) return byTime;
  return left.id < right.id ? 1 : -1;
}

function encodeCursor({ occurredAt, id }: ThreadCursor): string {
  return `${occurredAt.getTime()}_${id}`;
}

function decodeCursor(value: string): ThreadCursor {
  const [, time, id] = value.match(/^(\d{1,15})_(.+)$/) ?? [];
  if (!time || !id || !UUID.test(id)) throw new Error("Invalid before: use the nextCursor of an earlier response.");
  return { occurredAt: new Date(Number(time)), id: id.toLowerCase() };
}

function inboundEntry(message: StoredInboundMessage): ConversationEntry {
  return { ...message, direction: "INBOUND" };
}

function campaignEntry({ message, templateBody, ...rest }: CampaignThreadMessage): ConversationEntry {
  const base = { ...rest, direction: "OUTBOUND" as const };
  const content = fixedMessage(message);
  if (content.kind === "text") return { ...base, kind: "TEXT", text: content.body };
  if (content.kind === "template") {
    const text = templateBody === null ? null : renderTemplatePreview(templateBody, content.variables).rendered;
    return { ...base, kind: "TEMPLATE", text, templateName: content.templateId };
  }
  return {
    ...base,
    kind: content.mediaType === "image" ? "IMAGE" : content.mediaType === "video" ? "VIDEO" : "DOCUMENT",
    text: content.caption ?? null,
    media: { url: content.url, ...(content.fileName ? { fileName: content.fileName } : {}) },
  };
}
