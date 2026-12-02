import { ContactValidationError, normalizePhoneE164 } from "./contact.js";

export type ContactImportMapping = {
  phone: string;
  name?: string;
};

export type ContactImportRow =
  | { rowNumber: number; status: "VALID"; phoneE164: string; name?: string }
  | { rowNumber: number; status: "INVALID"; errors: ReadonlyArray<{ code: "INVALID_PHONE" | "EMPTY_NAME"; message: string }> };

export type ContactImportValidation = { rows: ReadonlyArray<ContactImportRow> };

export function validateImportRows(rows: ReadonlyArray<Record<string, string>>, mapping: ContactImportMapping): ContactImportValidation {
  if (!mapping.phone) throw new Error("phone mapping is required.");
  const headers = new Set(rows.flatMap((row) => Object.keys(row)));
  if (!headers.has(mapping.phone)) throw new Error(`Mapped phone header was not found: ${mapping.phone}`);
  if (mapping.name && !headers.has(mapping.name)) throw new Error(`Mapped name header was not found: ${mapping.name}`);
  return {
    rows: rows.map((row, index) => validateRow(row, mapping, index + 2)),
  };
}

function validateRow(row: Record<string, string>, mapping: ContactImportMapping, rowNumber: number): ContactImportRow {
  try {
    const phoneE164 = normalizePhoneE164(row[mapping.phone] ?? "");
    const name = mapping.name ? row[mapping.name]?.trim() : undefined;
    if (name === "") throw new ContactValidationError("EMPTY_NAME", "Contact name cannot be empty.");
    return { rowNumber, status: "VALID", phoneE164, ...(name === undefined ? {} : { name }) };
  } catch (error) {
    if (error instanceof ContactValidationError) {
      return { rowNumber, status: "INVALID", errors: [{ code: error.code, message: error.message }] };
    }
    throw error;
  }
}
