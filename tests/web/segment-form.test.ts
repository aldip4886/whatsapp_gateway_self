import { describe, expect, it } from "vitest";
import { emptySegmentForm, segmentFormFromSegment, segmentPayloadFromForm } from "../../apps/web/lib/segment-form.js";

describe("segment form", () => {
  it("builds a payload with tag, group, and trimmed field rules", () => {
    const form = {
      ...emptySegmentForm(),
      name: " Jakarta ",
      match: "ALL" as const,
      tagIds: ["t-1"],
      fieldRules: [{ field: "phoneE164" as const, operator: "STARTS_WITH" as const, value: " +6221 " }],
    };

    expect(segmentPayloadFromForm(form)).toEqual({ ok: true, payload: { name: "Jakarta", match: "ALL", tagIds: ["t-1"], groupIds: [], fieldRules: [{ field: "phoneE164", operator: "STARTS_WITH", value: "+6221" }] } });
  });

  it.each([
    [{ name: " " }, "Nama segment wajib diisi."],
    [{ tagIds: [], fieldRules: [] }, "Pilih minimal satu tag, grup, atau aturan field."],
    [{ fieldRules: [{ field: "name" as const, operator: "EQUALS" as const, value: " " }] }, "Nilai aturan field wajib diisi."],
    [{ fieldRules: [{ field: "phoneE164" as const, operator: "STARTS_WITH" as const, value: "6221" }] }, "Nilai nomor harus diawali + dan berisi angka, misalnya +6221."],
  ])("rejects an incomplete form %o", (override, error) => {
    const form = { ...emptySegmentForm(), name: "S", tagIds: ["t-1"], ...override };

    expect(segmentPayloadFromForm(form)).toEqual({ ok: false, error });
  });

  it("prefills the form from a saved segment", () => {
    expect(segmentFormFromSegment({ id: "s-1", name: "VIP", key: "vip", match: "ANY", tagIds: ["t-1"], groupIds: ["g-1"], fieldRules: [{ field: "name", operator: "CONTAINS", value: "Budi" }] }))
      .toEqual({ name: "VIP", match: "ANY", tagIds: ["t-1"], groupIds: ["g-1"], fieldRules: [{ field: "name", operator: "CONTAINS", value: "Budi" }] });
  });
});
