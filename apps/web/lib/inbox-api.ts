import { apiErrorMessage } from "./api-error.js";
import { requestJson } from "./http.js";

export type LastMessage = { direction: "INBOUND" | "OUTBOUND"; kind: string; text: string | null; occurredAt: string };

export type Assignee = { id: string; name: string | null };
export type ConversationView = "all" | "unassigned" | "mine" | "waiting" | "resolved";

export type Conversation = {
  id: string;
  contact: { id: string; phoneE164: string; name: string | null } | null;
  profileName: string | null;
  lastMessageAt: string;
  inboundCount: number;
  unreadCount: number;
  lastMessage: LastMessage | null;
  status: "OPEN" | "RESOLVED";
  assignee: Assignee | null;
  waitingSince: string | null;
  /** The contact's tags. */
  labels?: readonly Label[];
};

export type Label = { id: string; name: string };

export type ThreadMessage = {
  id: string;
  /** NOTE: an internal note of the team, never sent to the participant. */
  direction: "INBOUND" | "OUTBOUND" | "NOTE";
  kind?: string;
  text: string | null;
  occurredAt: string;
  /** Meta's type name of a customer message. */
  providerType?: string;
  media?: { fileName?: string } | null;
  templateName?: string;
  status?: string;
  campaign?: { id: string; name: string };
  failureReason?: string | null;
  author?: { id: string; name: string | null };
  failureCode?: string | null;
};

export type Thread = {
  conversation: Conversation;
  replyWindow: { closesAt: string | null; remainingMs: number };
  /** Newest first. */
  messages: readonly ThreadMessage[];
  nextCursor: string | null;
};

export type ReplyTemplate = { providerTemplateId: string; name: string; language: string; category: string; variables: readonly string[]; body?: string };

export type ReplyPayload =
  | { kind: "text"; body: string }
  | { kind: "template"; templateId: string; language: string; variables: Readonly<Record<string, string>> };

/** A refused reply, with the gateway's reason code when it has one. */
export class ReplyError extends Error {
  constructor(message: string, readonly code: string | undefined) {
    super(message);
    this.name = "ReplyError";
  }
}

/** Someone else changed the owner first; `assignee` is the owner now. */
export class AssignmentError extends Error {
  constructor(message: string, readonly assignee: Assignee | null) {
    super(message);
    this.name = "AssignmentError";
  }
}

const conversationUrl = (id: string): string => `/api/v1/conversations/${encodeURIComponent(id)}`;

export function listConversations(input: { search: string; page: number; view?: ConversationView; label?: string }, fetcher: typeof fetch = fetch): Promise<{ conversations: readonly Conversation[]; total: number; limit: number }> {
  const query = new URLSearchParams({
    page: String(input.page),
    ...(input.search.trim() ? { query: input.search.trim() } : {}),
    ...(input.view && input.view !== "all" ? { view: input.view } : {}),
    ...(input.label ? { label: input.label } : {}),
  });
  return requestJson(`/api/v1/conversations?${query.toString()}`, {}, "Daftar percakapan gagal dimuat.", fetcher);
}

export function getThread(id: string, before?: string, fetcher: typeof fetch = fetch): Promise<Thread> {
  return requestJson(`${conversationUrl(id)}${before ? `?before=${encodeURIComponent(before)}` : ""}`, {}, "Percakapan gagal dimuat.", fetcher);
}

export async function markRead(id: string, count: number, fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher(`${conversationUrl(id)}/read`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ count }) });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Percakapan gagal ditandai sudah dibaca."));
}

/** Applies only while `expectedAssigneeId` is still the owner. */
export async function assignConversation(id: string, input: { assigneeId: string | null; expectedAssigneeId: string | null }, fetcher: typeof fetch = fetch): Promise<Assignee | null> {
  const response = await fetcher(`${conversationUrl(id)}/assignment`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const body = await response.json().catch(() => undefined) as { error?: unknown; code?: unknown; assignee?: Assignee | null } | undefined;
  if (response.ok) return body?.assignee ?? null;
  if (body?.code === "ASSIGNMENT_CHANGED") {
    const owner = body.assignee ?? null;
    throw new AssignmentError(owner ? `Percakapan ini sudah ditangani ${owner.name ?? "anggota tim lain"}.` : "Percakapan ini baru saja dilepas. Coba lagi.", owner);
  }
  throw new Error(typeof body?.error === "string" ? body.error : "Penanggung jawab gagal diubah. Coba lagi.");
}

export async function setConversationStatus(id: string, status: "OPEN" | "RESOLVED", fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher(`${conversationUrl(id)}/status`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Status percakapan gagal diubah."));
}

export async function listAssignees(fetcher: typeof fetch = fetch): Promise<readonly Assignee[]> {
  return (await requestJson<{ members: readonly Assignee[] }>("/api/v1/conversation-assignees", {}, "Daftar anggota tim gagal dimuat.", fetcher)).members;
}

export async function listReplyTemplates(fetcher: typeof fetch = fetch): Promise<readonly ReplyTemplate[]> {
  return (await requestJson<{ templates: readonly ReplyTemplate[] }>("/api/v1/reply-templates", {}, "Template gagal dimuat.", fetcher)).templates;
}

/** Sending again with the same key and message never sends a second message. */
export async function sendReply(id: string, input: { key: string; message: ReplyPayload }, fetcher: typeof fetch = fetch): Promise<ThreadMessage> {
  const response = await fetcher(`${conversationUrl(id)}/replies`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  const body = await response.json().catch(() => undefined) as { error?: unknown; code?: unknown } | undefined;
  if (!response.ok) {
    throw new ReplyError(typeof body?.error === "string" ? body.error : "Balasan gagal dikirim. Coba lagi.", typeof body?.code === "string" ? body.code : undefined);
  }
  return { direction: "OUTBOUND", ...body } as unknown as ThreadMessage;
}
