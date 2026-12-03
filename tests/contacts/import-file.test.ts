import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { decodeContactImport } from "../../src/modules/contacts/domain/import-file.js";

const bytes = (value: string) => new TextEncoder().encode(value);

describe("contact import file decoding", () => {
  it("decodes quoted CSV fields and removes a UTF-8 BOM from headers", async () => {
    await expect(decodeContactImport({
      name: "contacts.csv",
      content: bytes('\uFEFFname,phone\n"Ari, Jr",+628120000001'),
    })).resolves.toEqual([{ name: "Ari, Jr", phone: "+628120000001" }]);
  });

  it("rejects an unsupported file extension", async () => {
    await expect(decodeContactImport({ name: "contacts.txt", content: bytes("phone\n+628120000001") }))
      .rejects.toThrow("CSV or XLSX");
  });

  it("rejects malformed quoted CSV input", async () => {
    await expect(decodeContactImport({ name: "contacts.csv", content: bytes('name,phone\n"Ari,+628120000001') }))
      .rejects.toThrow("Invalid CSV");
  });

  it("decodes the first visible XLSX sheet", async () => {
    const workbook = XLSX.utils.book_new();
    const hidden = XLSX.utils.aoa_to_sheet([["phone"], ["+628120000001"]]);
    const visible = XLSX.utils.aoa_to_sheet([["phone"], ["+628120000002"]]);
    XLSX.utils.book_append_sheet(workbook, hidden, "Hidden");
    XLSX.utils.book_append_sheet(workbook, visible, "Visible");
    workbook.Workbook = { Sheets: [{ Hidden: 1 }, { Hidden: 0 }] };
    await expect(decodeContactImport({ name: "contacts.xlsx", content: XLSX.write(workbook, { type: "array", bookType: "xlsx" }) })).resolves.toEqual([{ phone: "+628120000002" }]);
  });
});
