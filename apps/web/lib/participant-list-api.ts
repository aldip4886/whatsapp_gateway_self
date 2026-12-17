import { apiErrorMessage } from "./api-error.js";
import { requestJson } from "./http.js";

export type ParticipantFile = { fileName: string; contentBase64: string };
export type ParticipantMapping = { phone: string; name?: string; consent?: string };

export type ParticipantRow = {
  rowNumber: number;
  status: "VALID" | "DUPLICATE" | "REFUSED" | "INVALID";
  phoneInput: string;
  phoneE164?: string;
  name?: string;
  adjusted?: boolean;
  reason?: "SAME_DETAILS" | "DIFFERENT_DETAILS" | "INVALID_PHONE" | "SHORTENED_BY_EXCEL" | "VALUE_TOO_LONG";
  contactable?: "YES" | "NO_CONSENT" | "OPTED_OUT";
};

export type ParticipantCounts = Record<"total" | "valid" | "duplicate" | "refused" | "invalid" | "adjusted" | "withConsent" | "withoutConsent" | "optedOut", number>;

export type ParticipantPreview = {
  headers: string[];
  mapping: ParticipantMapping | null;
  columns: string[];
  counts: ParticipantCounts | null;
  rows: ParticipantRow[];
};

export type ParticipantList = { id: string; name: string; columns: string[]; participantCount: number; createdAt: string };
export type SavedParticipantList = { id: string; name: string; participantCount: number; consentsRecorded: number };

const LISTS_URL = "/api/v1/participant-lists";

/** Reads the file without saving. Without a mapping the API recognizes common column names. */
export function previewParticipants(file: ParticipantFile, mapping?: ParticipantMapping, fetcher: typeof fetch = fetch): Promise<ParticipantPreview> {
  return requestJson(`${LISTS_URL}/preview`, { method: "POST", body: JSON.stringify({ ...file, ...(mapping ? { mapping } : {}) }) }, "File gagal dibaca.", fetcher);
}

export function saveParticipants(input: ParticipantFile & { name: string; mapping: ParticipantMapping }, fetcher: typeof fetch = fetch): Promise<SavedParticipantList> {
  return requestJson(LISTS_URL, { method: "POST", body: JSON.stringify(input) }, "Daftar peserta gagal disimpan.", fetcher);
}

export function listParticipantLists(fetcher: typeof fetch = fetch): Promise<ParticipantList[]> {
  return requestJson(LISTS_URL, {}, "Daftar peserta gagal dimuat.", fetcher);
}

export async function deleteParticipantList(id: string, fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher(`${LISTS_URL}/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Daftar peserta gagal dihapus."));
}

const REASONS: Readonly<Record<NonNullable<ParticipantRow["reason"]>, string>> = {
  SHORTENED_BY_EXCEL: "Nomor dipendekkan Excel. Ubah format kolom menjadi Teks, lalu isi ulang nomornya.",
  INVALID_PHONE: "Nomor tidak dikenali. Contoh yang benar: 081234567890.",
  VALUE_TOO_LONG: "Isi salah satu kolom terlalu panjang.",
  SAME_DETAILS: "Nomor ini sudah ada di baris sebelumnya.",
  DIFFERENT_DETAILS: "Nomor ini sudah ada di baris sebelumnya, tetapi datanya berbeda. Hanya baris pertama yang dipakai.",
};

const CONTACTABLE: Readonly<Record<NonNullable<ParticipantRow["contactable"]>, string>> = {
  YES: "Siap dikirimi pesan.",
  NO_CONSENT: "Belum ada persetujuan; tidak akan dikirimi pesan.",
  OPTED_OUT: "Pernah berhenti berlangganan; tidak akan dikirimi pesan.",
};

/** What a row means for the organizer. */
export function rowNote(row: ParticipantRow): string {
  if (row.status === "REFUSED") return "Menjawab tidak bersedia; tidak dimasukkan.";
  if (row.reason) return REASONS[row.reason];
  const contactable = row.contactable ? CONTACTABLE[row.contactable] : "";
  return row.adjusted ? `Nomor dilengkapi dengan +62. ${contactable}` : contactable;
}
