import { requestJson } from "./http.js";

export type SenderOption = { id: string; displayName: string | null; providerPhoneNumberId: string };

export function listSenders(fetcher: typeof fetch = fetch): Promise<SenderOption[]> {
  return requestJson("/api/v1/senders", {}, "Daftar sender gagal dimuat.", fetcher);
}

export function senderLabel(sender: SenderOption): string {
  return sender.displayName ? `${sender.displayName} (${sender.providerPhoneNumberId})` : sender.providerPhoneNumberId;
}
