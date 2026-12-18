import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { ContactPanel, ConversationContextStore, ConversationLabel, ConversationNote, LabelResult } from "../domain/context.js";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const MAX_LABEL_LENGTH = 60;
const MAX_NOTE_LENGTH = 2_000;
const PANEL_CAMPAIGNS = 10;

/**
 * The customer's context beside a conversation: contact panel, labels and internal notes.
 * Nothing here sends to WhatsApp or changes consent; consent stays with `contact:write`.
 */
export class ConversationContextService {
  constructor(private readonly store: ConversationContextStore) {}

  async panel(context: AuthorizationContext, conversationId: string): Promise<ContactPanel> {
    requirePermission(context, "conversation:read");
    const panel = UUID.test(conversationId) ? await this.store.panel(context.organizationId, conversationId, PANEL_CAMPAIGNS) : null;
    if (!panel) throw new Error("Conversation was not found.");
    return panel;
  }

  async listLabels(context: AuthorizationContext): Promise<readonly ConversationLabel[]> {
    requirePermission(context, "conversation:read");
    return this.store.listLabels(context.organizationId);
  }

  /** Normalized like contact tags, so "VIP" and "vip" are one label. */
  async addLabel(context: AuthorizationContext, conversationId: string, rawName: string): Promise<{ labels: readonly ConversationLabel[] }> {
    requirePermission(context, "conversation:write");
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name || name.length > MAX_LABEL_LENGTH) throw new Error(`Invalid label: use between 1 and ${MAX_LABEL_LENGTH} characters.`);
    const key = name.toLocaleLowerCase("id-ID");
    return labelsOf(UUID.test(conversationId)
      ? await this.store.addLabel({ organizationId: context.organizationId, conversationId, actorId: context.userId, name, key })
      : { kind: "not_found" });
  }

  async removeLabel(context: AuthorizationContext, conversationId: string, tagId: string): Promise<{ labels: readonly ConversationLabel[] }> {
    requirePermission(context, "conversation:write");
    if (!UUID.test(tagId)) throw new Error("Invalid label: it must be a label ID.");
    return labelsOf(UUID.test(conversationId)
      ? await this.store.removeLabel({ organizationId: context.organizationId, conversationId, actorId: context.userId, tagId: tagId.toLowerCase() })
      : { kind: "not_found" });
  }

  async addNote(context: AuthorizationContext, conversationId: string, rawText: string): Promise<ConversationNote> {
    requirePermission(context, "conversation:write");
    const text = rawText.trim();
    if (!text || text.length > MAX_NOTE_LENGTH) throw new Error(`Invalid note: use between 1 and ${MAX_NOTE_LENGTH} characters.`);
    const note = UUID.test(conversationId)
      ? await this.store.addNote({ organizationId: context.organizationId, conversationId, authorId: context.userId, text })
      : null;
    if (!note) throw new Error("Conversation was not found.");
    return note;
  }
}

function labelsOf(result: LabelResult): { labels: readonly ConversationLabel[] } {
  if (result.kind === "not_found") throw new Error("Conversation was not found.");
  if (result.kind === "no_contact") throw new Error("Labels need a contact, and WhatsApp has shared no phone number for this conversation yet.");
  return { labels: result.labels };
}
