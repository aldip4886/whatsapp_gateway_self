import { describe, expect, it } from "vitest";
import { validateImportSelection } from "../../apps/web/lib/import-form.js";

describe("contact import form", () => {
  it("accepts CSV and XLSX with a phone mapping", () => {
    expect(validateImportSelection({ fileName: "contacts.csv", phoneColumn: "phone", nameColumn: "name" })).toEqual({ valid: true });
    expect(validateImportSelection({ fileName: "contacts.xlsx", phoneColumn: "mobile" })).toEqual({ valid: true });
  });

  it("rejects unsupported files and missing phone mapping", () => {
    expect(validateImportSelection({ fileName: "contacts.txt", phoneColumn: "phone" })).toMatchObject({ valid: false });
    expect(validateImportSelection({ fileName: "contacts.csv", phoneColumn: "" })).toMatchObject({ valid: false });
  });
});
