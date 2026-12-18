import { apiErrorMessage } from "./api-error.js";
import { requestJson } from "./http.js";

export type LastMessage = { direction: "INBOUND" | "OUTBOUND"; kind: string; text: string | null; occurredAt: string };

export type Conversation = {
  id: string;
  contact: { id: string; phoneE164: string; name: string | null } | null;
  profileName: string | null;
  lastMessageAt: string;
  inboundCount: number;
  unreadCount: number;
  lastMessage: LastMessage | null;
};

export type ThreadMessage = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  kind: string;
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

const conversationUrl = (id: string): string => `/api/v1/conversations/${encodeURIComponent(id)}`;

export function listConversations(input: { search: string; page: number }, fetcher: typeof fetch = fetch): Promise<{ conversations: readonly Conversation[]; total: number; limit: number }> {
  const query = new URLSearchParams({ page: String(input.page), ...(input.search.trim() ? { query: input.search.trim() } : {}) });
  return requestJson(`/api/v1/conversations?${query.toString()}`, {}, "Daftar percakapan gagal dimuat.", fetcher);
}

export function getThread(id: string, before?: string, fetcher: typeof fetch = fetch): Promise<Thread> {
  return requestJson(`${conversationUrl(id)}${before ? `?before=${encodeURIComponent(before)}` : ""}`, {}, "Percakapan gagal dimuat.", fetcher);
}

export async function markRead(id: string, count: number, fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher(`${conversationUrl(id)}/read`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ count }) });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Percakapan gagal ditandai sudah dibaca."));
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
