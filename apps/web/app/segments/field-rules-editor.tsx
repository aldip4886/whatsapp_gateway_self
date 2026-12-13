"use client";

import {
  emptyFieldRule,
  FIELD_LABELS,
  OPERATOR_LABELS,
  type SegmentField,
  type SegmentFieldOperator,
  type SegmentFieldRule,
} from "../../lib/segment-form.js";

type Props = {
  rules: readonly SegmentFieldRule[];
  onChange: (rules: SegmentFieldRule[]) => void;
};

const MAX_RULES = 20;

export function FieldRulesEditor({ rules, onChange }: Props) {
  function update(index: number, patch: Partial<SegmentFieldRule>) {
    onChange(rules.map((rule, position) => (position === index ? { ...rule, ...patch } : rule)));
  }

  return (
    <fieldset style={{ display: "grid", gap: 8 }}>
      <legend>Aturan field kontak</legend>
      {rules.length === 0 && <p>Belum ada aturan field.</p>}
      {rules.map((rule, index) => (
        <div key={index} style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select aria-label="Field" value={rule.field} onChange={(event) => update(index, { field: event.target.value as SegmentField })}>
            {(Object.keys(FIELD_LABELS) as SegmentField[]).map((field) => <option key={field} value={field}>{FIELD_LABELS[field]}</option>)}
          </select>
          <select aria-label="Operator" value={rule.operator} onChange={(event) => update(index, { operator: event.target.value as SegmentFieldOperator })}>
            {(Object.keys(OPERATOR_LABELS) as SegmentFieldOperator[]).map((operator) => <option key={operator} value={operator}>{OPERATOR_LABELS[operator]}</option>)}
          </select>
          <input
            aria-label="Nilai"
            value={rule.value}
            maxLength={100}
            placeholder={rule.field === "phoneE164" ? "+6221" : "Budi"}
            onChange={(event) => update(index, { value: event.target.value })}
          />
          <button type="button" onClick={() => onChange(rules.filter((_, position) => position !== index))}>Hapus</button>
        </div>
      ))}
      <button type="button" disabled={rules.length >= MAX_RULES} onClick={() => onChange([...rules, emptyFieldRule()])}>+ Tambah aturan field</button>
      <small>Nama dicocokkan tanpa membedakan huruf besar/kecil. Nomor tersimpan dalam format E.164, jadi awali dengan +, misalnya +6221.</small>
    </fieldset>
  );
}
