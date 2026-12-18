import { requestJson } from "./http.js";

export type ContactRow = { id: string; phoneE164: string; name?: string; createdAt: string };
export type ContactPage = { contacts: readonly ContactRow[]; total: number; page: number; limit: number };

export const CONTACT_PAGE_SIZE = 20;

export function listContacts(input: { search: string; page: number }, fetcher: typeof fetch = fetch): Promise<ContactPage> {
  const query = new URLSearchParams({ page: String(input.page), limit: String(CONTACT_PAGE_SIZE), ...(input.search.trim() ? { query: input.search.trim() } : {}) });
  return requestJson(`/api/v1/contacts?${query.toString()}`, {}, "Daftar kontak gagal dimuat.", fetcher);
}

/** +6281100000013 as 0811-0000-0013, the way participants write their number. */
export function localPhone(phoneE164: string): string {
  if (!phoneE164.startsWith("+62")) return phoneE164;
  const digits = `0${phoneE164.slice(3)}`;
  return digits.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}
