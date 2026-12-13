import type { FormResult } from "./campaign-form.js";

export type SegmentMatch = "ANY" | "ALL";
export type SegmentField = "name" | "phoneE164";
export type SegmentFieldOperator = "EQUALS" | "STARTS_WITH" | "CONTAINS";
export type SegmentFieldRule = { field: SegmentField; operator: SegmentFieldOperator; value: string };

export type SavedSegmentView = {
  id: string;
  name: string;
  key: string;
  match: SegmentMatch;
  tagIds: string[];
  groupIds: string[];
  fieldRules: SegmentFieldRule[];
};

export type SegmentForm = {
  name: string;
  match: SegmentMatch;
  tagIds: string[];
  groupIds: string[];
  fieldRules: SegmentFieldRule[];
};

export type SegmentPayload = SegmentForm;

export const FIELD_LABELS: Readonly<Record<SegmentField, string>> = { name: "Nama kontak", phoneE164: "Nomor WhatsApp" };
export const OPERATOR_LABELS: Readonly<Record<SegmentFieldOperator, string>> = { EQUALS: "sama dengan", STARTS_WITH: "diawali", CONTAINS: "mengandung" };

export function emptySegmentForm(): SegmentForm {
  return { name: "", match: "ANY", tagIds: [], groupIds: [], fieldRules: [] };
}

export function emptyFieldRule(): SegmentFieldRule {
  return { field: "phoneE164", operator: "STARTS_WITH", value: "" };
}

export function segmentFormFromSegment(segment: SavedSegmentView): SegmentForm {
  return {
    name: segment.name,
    match: segment.match,
    tagIds: [...segment.tagIds],
    groupIds: [...segment.groupIds],
    fieldRules: segment.fieldRules.map((rule) => ({ ...rule })),
  };
}

export function segmentPayloadFromForm(form: SegmentForm): FormResult<SegmentPayload> {
  const name = form.name.trim();
  if (!name) return { ok: false, error: "Nama segment wajib diisi." };
  const fieldRules = form.fieldRules.map((rule) => ({ ...rule, value: rule.value.trim() }));
  if (form.tagIds.length + form.groupIds.length + fieldRules.length === 0) {
    return { ok: false, error: "Pilih minimal satu tag, grup, atau aturan field." };
  }
  if (fieldRules.some((rule) => !rule.value)) return { ok: false, error: "Nilai aturan field wajib diisi." };
  // Stored numbers are E.164, so a phone rule without the leading + never matches.
  if (fieldRules.some((rule) => rule.field === "phoneE164" && !/^\+\d{1,15}$/.test(rule.value))) {
    return { ok: false, error: "Nilai nomor harus diawali + dan berisi angka, misalnya +6221." };
  }
  return { ok: true, payload: { name, match: form.match, tagIds: [...form.tagIds], groupIds: [...form.groupIds], fieldRules } };
}
