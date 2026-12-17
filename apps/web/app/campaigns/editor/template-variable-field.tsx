"use client";

import { acceptsContactName, describeVariableKey, type TemplateVariable } from "../../../lib/campaign-form.js";

type Props = {
  variableKey: string;
  value: TemplateVariable;
  /** Columns of the participant list chosen as the audience. */
  columns: readonly string[];
  onChange: (value: TemplateVariable) => void;
};

const COLUMN_PREFIX = "column:";

function sourceOf(value: TemplateVariable): string {
  if (typeof value === "string") return "fixed";
  return value.field === "name" ? "name" : `${COLUMN_PREFIX}${value.column}`;
}

function variableFrom(source: string): TemplateVariable {
  if (source === "fixed") return "";
  return source === "name" ? { field: "name" } : { field: "column", column: source.slice(COLUMN_PREFIX.length) };
}

/** One template variable: the same text for everyone, the recipient's name, or a participant list column. */
export function TemplateVariableField({ variableKey, value, columns, onChange }: Props) {
  const label = describeVariableKey(variableKey);
  const missingColumn = typeof value !== "string" && value.field === "column" && !columns.includes(value.column) ? value.column : undefined;

  return (
    <div role="group" aria-label={label} style={{ display: "grid", gap: 4 }}>
      <span>{label}</span>
      {acceptsContactName(variableKey) && (
        <select aria-label={`Sumber isi ${label}`} value={sourceOf(value)} onChange={(event) => onChange(variableFrom(event.target.value))}>
          <option value="fixed">Teks yang sama untuk semua</option>
          <option value="name">Nama kontak</option>
          {columns.map((column) => <option key={column} value={`${COLUMN_PREFIX}${column}`}>Kolom: {column}</option>)}
          {missingColumn !== undefined && <option value={`${COLUMN_PREFIX}${missingColumn}`}>Kolom: {missingColumn} (tidak ada di audiens)</option>}
        </select>
      )}
      {missingColumn !== undefined && <p role="alert">Kolom {missingColumn} tidak ada di audiens yang dipilih. Pilih daftar peserta yang memilikinya atau ganti sumber isi ini.</p>}
      {typeof value === "string" ? (
        <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <label>
          Pengganti jika kosong{" "}
          <input value={value.fallback ?? ""} placeholder={value.field === "name" ? "Bapak/Ibu" : ""} onChange={(event) => onChange({ ...value, fallback: event.target.value })} />
        </label>
      )}
    </div>
  );
}
