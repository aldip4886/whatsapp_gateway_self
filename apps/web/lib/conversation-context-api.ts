import { apiErrorMessage } from "./api-error.js";
import { requestJson } from "./http.js";
import type { Label, ThreadMessage } from "./inbox-api.js";

export type ContactPanel = {
  conversationId: string;
  contact: { id: string; name: string | null; phoneE164: string } | null;
  profileName: string | null;
  labels: readonly Label[];
  consent: { status: "OPTED_IN" | "OPTED_OUT"; source: string; recordedAt: string } | null;
  campaigns: ReadonlyArray<{ campaign: { id: string; name: string }; status: string | null; at: string }>;
};

const conversationUrl = (id: string): string => `/api/v1/conversations/${encodeURIComponent(id)}`;

async function sendJson<T>(url: string, method: string, body: unknown, fallbackError: string, fetcher: typeof fetch): Promise<T> {
  const response = await fetcher(url, {
    method,
    credentials: "include",
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, fallbackError));
  return (await response.json()) as T;
}

export function getContactPanel(id: string, fetcher: typeof fetch = fetch): Promise<ContactPanel> {
  return requestJson(`${conversationUrl(id)}/contact`, {}, "Data kontak gagal dimuat.", fetcher);
}

export async function listLabels(fetcher: typeof fetch = fetch): Promise<readonly Label[]> {
  return (await requestJson<{ labels: readonly Label[] }>("/api/v1/conversation-labels", {}, "Daftar label gagal dimuat.", fetcher)).labels;
}

export async function addLabel(id: string, name: string, fetcher: typeof fetch = fetch): Promise<readonly Label[]> {
  return (await sendJson<{ labels: readonly Label[] }>(`${conversationUrl(id)}/labels`, "POST", { name }, "Label gagal ditambahkan.", fetcher)).labels;
}

export async function removeLabel(id: string, labelId: string, fetcher: typeof fetch = fetch): Promise<readonly Label[]> {
  return (await sendJson<{ labels: readonly Label[] }>(`${conversationUrl(id)}/labels/${encodeURIComponent(labelId)}`, "DELETE", undefined, "Label gagal dihapus.", fetcher)).labels;
}

/** Notes stay inside the team; the gateway has no way to send one to the participant. */
export async function addNote(id: string, text: string, fetcher: typeof fetch = fetch): Promise<ThreadMessage> {
  const note = await sendJson<Omit<ThreadMessage, "direction">>(`${conversationUrl(id)}/notes`, "POST", { text }, "Catatan gagal disimpan.", fetcher);
  return { ...note, direction: "NOTE" };
}
