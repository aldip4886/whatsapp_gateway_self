"use client";

import { acceptsContactName, describeVariableKey, type TemplateVariable } from "../../lib/campaign-form.js";

type Props = {
  variableKey: string;
  value: TemplateVariable;
  onChange: (value: TemplateVariable) => void;
};

/** One template variable: the same text for everyone, or each recipient's own name. */
export function TemplateVariableField({ variableKey, value, onChange }: Props) {
  const label = describeVariableKey(variableKey);
  const usesName = typeof value !== "string";

  return (
    <div role="group" aria-label={label} style={{ display: "grid", gap: 4 }}>
      <span>{label}</span>
      {acceptsContactName(variableKey) && (
        <select aria-label={`Sumber isi ${label}`} value={usesName ? "name" : "fixed"} onChange={(event) => onChange(event.target.value === "name" ? { field: "name" } : "")}>
          <option value="fixed">Teks yang sama untuk semua</option>
          <option value="name">Nama kontak</option>
        </select>
      )}
      {usesName ? (
        <label>
          Pengganti jika nama kosong{" "}
          <input value={value.fallback ?? ""} placeholder="Bapak/Ibu" onChange={(event) => onChange({ field: "name", fallback: event.target.value })} />
        </label>
      ) : (
        <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      )}
    </div>
  );
}
