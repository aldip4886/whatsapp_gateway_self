import { describe, expect, it } from "vitest";
import { validateImportRows } from "../../src/modules/contacts/domain/contact-import.js";

describe("contact import row validation", () => {
  it("normalizes mapped phone values into valid rows", () => {
    expect(validateImportRows([{ mobile: "+62 812-0000-0001", full_name: "Ari" }], {
      phone: "mobile",
      name: "full_name",
    }).rows).toEqual([{
      rowNumber: 2,
      status: "VALID",
      phoneE164: "+6281200000001",
      name: "Ari",
    }]);
  });

  it("reports row errors without rejecting other rows", () => {
    expect(validateImportRows([{ phone: "invalid" }, { phone: "+628120000002" }], { phone: "phone" }).rows).toEqual([
      { rowNumber: 2, status: "INVALID", errors: [{ code: "INVALID_PHONE", message: "Phone must be a valid E.164 number." }] },
      { rowNumber: 3, status: "VALID", phoneE164: "+628120000002" },
    ]);
  });

  it("omits a blank optional name", () => {
    expect(validateImportRows([{ phone: "+628120000002", name: "   " }], { phone: "phone", name: "name" }).rows).toEqual([
      { rowNumber: 2, status: "VALID", phoneE164: "+628120000002" },
    ]);
  });

  it("rejects a mapping whose phone header is absent", () => {
    expect(() => validateImportRows([{ mobile: "+628120000001" }], { phone: "phone" }))
      .toThrow("phone");
  });
});
