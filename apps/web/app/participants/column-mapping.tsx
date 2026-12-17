"use client";

import type { ParticipantMapping } from "../../lib/participant-list-api.js";

type Props = {
  headers: readonly string[];
  mapping: ParticipantMapping | null;
  disabled: boolean;
  onChange: (mapping: ParticipantMapping) => void;
};

const FIELDS = [
  { key: "phone", label: "Kolom nomor WhatsApp", empty: "— pilih kolom —" },
  { key: "name", label: "Kolom nama", empty: "Tidak ada" },
  { key: "consent", label: "Kolom persetujuan (isi Ya/Tidak)", empty: "Tidak ada" },
] as const;

/** Says which columns hold the phone number, name and consent; a column can have one role. */
export function ColumnMapping({ headers, mapping, disabled, onChange }: Props) {
  function change(key: (typeof FIELDS)[number]["key"], column: string) {
    const others = Object.fromEntries(Object.entries(mapping ?? {}).filter(([field, value]) => field !== key && value !== column));
    const next = { ...others, ...(column ? { [key]: column } : {}) } as Partial<ParticipantMapping>;
    if (next.phone) onChange({ ...next, phone: next.phone });
  }

  return (
    <fieldset disabled={disabled} style={{ display: "grid", gap: 8 }}>
      <legend>Kolom</legend>
      {!mapping && <p role="alert">Kolom nomor WhatsApp tidak dikenali. Pilih kolomnya.</p>}
      {FIELDS.map(({ key, label, empty }) => (
        <label key={key}>
          {label}{" "}
          <select value={mapping?.[key] ?? ""} onChange={(event) => change(key, event.target.value)} disabled={key !== "phone" && !mapping}>
            <option value="" disabled={key === "phone"}>{empty}</option>
            {headers.map((header) => <option key={header} value={header} disabled={key !== "phone" && header === mapping?.phone}>{header}</option>)}
          </select>
        </label>
      ))}
    </fieldset>
  );
}
