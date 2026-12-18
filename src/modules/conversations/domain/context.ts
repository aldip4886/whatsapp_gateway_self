/** A conversation label is the contact's tag (ADR-free reuse, issue #20): labelling a conversation tags its contact. */
export type ConversationLabel = { id: string; name: string };

/** Written by the team for the team. Notes live in their own table, which nothing that sends to WhatsApp reads. */
export type ConversationNote = {
  id: string;
  text: string;
  author: { id: string; name: string | null };
  occurredAt: Date;
};

export type PanelConsent = { status: "OPTED_IN" | "OPTED_OUT"; source: string; recordedAt: Date };

export type PanelCampaign = {
  campaign: { id: string; name: string };
  /** The send outcome, or null while the campaign has not sent to this contact. */
  status: string | null;
  at: Date;
};

/** What an agent needs to continue a conversation. */
export type ContactPanel = {
  conversationId: string;
  /** Null while WhatsApp has shown only a user ID; labels need a contact. */
  contact: { id: string; name: string | null; phoneE164: string } | null;
  profileName: string | null;
  labels: readonly ConversationLabel[];
  /** The latest consent for the conversation's sender; null when none was ever recorded. */
  consent: PanelConsent | null;
  campaigns: readonly PanelCampaign[];
};

export type LabelChange = { organizationId: string; conversationId: string; actorId: string };

/** `no_contact`: the conversation has no contact yet, so there is nothing to tag. */
export type LabelResult = { kind: "changed"; labels: readonly ConversationLabel[] } | { kind: "not_found" } | { kind: "no_contact" };

export interface ConversationContextStore {
  panel(organizationId: string, conversationId: string, campaignLimit: number): Promise<ContactPanel | null>;
  addLabel(change: LabelChange & { name: string; key: string }): Promise<LabelResult>;
  removeLabel(change: LabelChange & { tagId: string }): Promise<LabelResult>;
  /** Null when the conversation is not in the organization. */
  addNote(input: { organizationId: string; conversationId: string; authorId: string; text: string }): Promise<ConversationNote | null>;
  /** The organization's labels, for the inbox filter. */
  listLabels(organizationId: string): Promise<readonly ConversationLabel[]>;
}
