import { ContactValidationError, normalizePhoneE164 } from "./contact.js";

export const MAX_PARTICIPANTS = 10_000;
/** Below Meta's 1,024-character limit for a template parameter. */
const MAX_VALUE_LENGTH = 1_000;

export type ParticipantMapping = { phone: string; name?: string; consent?: string };

/** One usable participant. `values` holds every column except phone and consent. */
export type Participant = {
  phoneE164: string;
  name?: string;
  values: Readonly<Record<string, string>>;
  statesConsent: boolean;
};

type RowBase = { rowNumber: number; phoneInput: string };

export type ParticipantRow =
  | (RowBase & Participant & { status: "VALID"; adjusted: boolean })
  | (RowBase & { status: "DUPLICATE"; phoneE164: string; name?: string; reason: "SAME_DETAILS" | "DIFFERENT_DETAILS" })
  | (RowBase & { status: "REFUSED"; phoneE164: string; name?: string })
  | (RowBase & { status: "INVALID"; name?: string; reason: "INVALID_PHONE" | "SHORTENED_BY_EXCEL" | "VALUE_TOO_LONG" });

type PhoneResult = { phoneE164: string; adjusted: boolean } | { reason: "INVALID_PHONE" | "SHORTENED_BY_EXCEL" };

/** Excel's display of long numbers, which has already lost digits. */
const SCIENTIFIC_NOTATION = /^\d(?:[.,]\d+)?E\+\d+$/i;
const INDONESIAN_MOBILE = /^(?:62|0)?(8\d{8,11})$/;

/**
 * Accepts E.164, and completes Indonesian mobile numbers written as 08…, 8…
 * (Excel drops the leading zero) or 628…. Anything else is reported, not guessed.
 */
export function normalizeParticipantPhone(input: string): PhoneResult {
  if (SCIENTIFIC_NOTATION.test(input.trim())) return { reason: "SHORTENED_BY_EXCEL" };
  const mobile = INDONESIAN_MOBILE.exec(input.trim().replace(/[\s().-]/g, ""));
  if (mobile) return { phoneE164: `+62${mobile[1]}`, adjusted: true };
  try {
    return { phoneE164: normalizePhoneE164(input), adjusted: false };
  } catch (error) {
    if (error instanceof ContactValidationError) return { reason: "INVALID_PHONE" };
    throw error;
  }
}

const CONSENT_HEADER = /bersedia|setuju|persetujuan|consent|izin/i;
const PHONE_HEADER = /whats\s*app|\bwa\b|\bhp\b|handphone|ponsel|telepon|\btelp\b|phone/i;
const NAME_HEADER = /^(?:nama(?: (?:peserta|lengkap|pegawai))?|(?:full ?)?name)$/i;

/** Suggests columns from common Indonesian and English headers; null without a phone column. */
export function guessMapping(headers: readonly string[]): ParticipantMapping | null {
  const consent = headers.find((header) => CONSENT_HEADER.test(header));
  const phone = headers.find((header) => header !== consent && PHONE_HEADER.test(header));
  const name = headers.find((header) => NAME_HEADER.test(header));
  return phone ? { phone, ...(name ? { name } : {}), ...(consent ? { consent } : {}) } : null;
}

const AGREES = /^(?:ya|yes|true|(?:saya )?(?:setuju|bersedia))\b|^(?:y|1)$/i;
/** An answer that also contains one of these is ambiguous and never counts as consent. */
const NEGATION = /\b(?:tidak|tdk|belum|no|not)\b/i;
const REFUSES = /^(?:no|false|(?:saya )?(?:tidak|tdk))\b|^(?:n|0)$/i;

function cell(record: Readonly<Record<string, string>>, column: string | undefined): string {
  return column === undefined ? "" : (record[column] ?? "").trim();
}

function statesConsent(answer: string): boolean {
  return AGREES.test(answer) && !NEGATION.test(answer);
}

function assertMapping(headers: readonly string[], mapping: ParticipantMapping): void {
  const used = [mapping.phone, mapping.name, mapping.consent].filter((column) => column !== undefined);
  if (new Set(used).size !== used.length || used.some((column) => !headers.includes(column))) {
    throw new Error("Invalid column mapping: choose a different existing column for each field.");
  }
}

/** Numbers refused in any row; a refusal wins over other rows with the same number. */
function refusedPhones(records: ReadonlyArray<Record<string, string>>, mapping: ParticipantMapping): ReadonlySet<string> {
  return new Set(records.flatMap((record) => {
    const phone = normalizeParticipantPhone(cell(record, mapping.phone));
    return "phoneE164" in phone && REFUSES.test(cell(record, mapping.consent)) ? [phone.phoneE164] : [];
  }));
}

export function readParticipants(
  records: ReadonlyArray<Record<string, string>>,
  mapping: ParticipantMapping,
): { columns: readonly string[]; rows: readonly ParticipantRow[] } {
  if (records.length === 0) throw new Error("The file has no participants.");
  if (records.length > MAX_PARTICIPANTS) throw new Error("A participant list can contain at most 10,000 rows.");
  const headers = Object.keys(records[0]!);
  assertMapping(headers, mapping);
  const columns = headers.filter((header) => header !== mapping.phone && header !== mapping.consent);
  const refused = refusedPhones(records, mapping);
  const firstDetails = new Map<string, string>();

  const rows = records.map((record, index): ParticipantRow => {
    const phoneInput = cell(record, mapping.phone);
    const name = cell(record, mapping.name);
    const base = { rowNumber: index + 2, phoneInput, ...(name ? { name } : {}) };
    const phone = normalizeParticipantPhone(phoneInput);
    if ("reason" in phone) return { ...base, status: "INVALID", reason: phone.reason };
    const { phoneE164 } = phone;
    if (refused.has(phoneE164)) return { ...base, status: "REFUSED", phoneE164 };
    const values = Object.fromEntries(columns.map((column) => [column, cell(record, column)]));
    if (Object.values(values).some((value) => value.length > MAX_VALUE_LENGTH)) return { ...base, status: "INVALID", reason: "VALUE_TOO_LONG" };
    const details = JSON.stringify(values);
    const first = firstDetails.get(phoneE164);
    if (first !== undefined) return { ...base, status: "DUPLICATE", phoneE164, reason: first === details ? "SAME_DETAILS" : "DIFFERENT_DETAILS" };
    firstDetails.set(phoneE164, details);
    return { ...base, status: "VALID", ...phone, values, statesConsent: statesConsent(cell(record, mapping.consent)) };
  });
  return { columns, rows };
}
