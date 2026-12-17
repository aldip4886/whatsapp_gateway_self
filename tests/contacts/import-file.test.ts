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

  describe("files as Excel writes them", () => {
    const xlsx = (sheet: XLSX.WorkSheet, date1904 = false) => {
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, "Peserta");
      workbook.Workbook = { ...workbook.Workbook, WBProps: { date1904 } };
      return { name: "peserta.xlsx", content: new Uint8Array(XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer) };
    };

    it("keeps every digit of phone numbers stored as numbers", async () => {
      const sheet = XLSX.utils.aoa_to_sheet([["WA"], [6281200000001], [81200000002]]);
      await expect(decodeContactImport(xlsx(sheet))).resolves.toEqual([{ WA: "6281200000001" }, { WA: "81200000002" }]);
    });

    it.each([false, true])("writes dates and times in Indonesian (1904 date system: %s)", async (date1904) => {
      const offset = date1904 ? 1_462 : 0;
      // 46027 is 5 January 2026 in the 1900 date system.
      const sheet = XLSX.utils.aoa_to_sheet([["Tanggal", "Mulai", "Jam"], [46027 - offset, 46027.375 - offset, 0.5625]]);
      sheet.A2!.z = "m/d/yy"; sheet.B2!.z = "yyyy-mm-dd hh:mm"; sheet.C2!.z = "hh:mm";
      await expect(decodeContactImport(xlsx(sheet, date1904))).resolves.toEqual([{ Tanggal: "5 Januari 2026", Mulai: "5 Januari 2026 09.00", Jam: "13.30" }]);
    });

    it("does not turn a duration into a date", async () => {
      const sheet = XLSX.utils.aoa_to_sheet([["Durasi"], [1.0625]]);
      sheet.A2!.z = "[h]:mm";
      await expect(decodeContactImport(xlsx(sheet))).resolves.toEqual([{ Durasi: "25:30" }]);
    });

    it("keeps other number formats as displayed", async () => {
      const sheet = XLSX.utils.aoa_to_sheet([["Biaya", "Angkatan"], [1500000, 7]]);
      sheet.A2!.z = "#,##0";
      await expect(decodeContactImport(xlsx(sheet))).resolves.toEqual([{ Biaya: "1,500,000", Angkatan: "7" }]);
    });

    it("reads semicolon-separated CSV from an Indonesian Excel", async () => {
      await expect(decodeContactImport({ name: "p.csv", content: bytes('Nama;WA;Tempat\r\n"Ari; Jr";0812;Jakarta, Aula\r\n') }))
        .resolves.toEqual([{ Nama: "Ari; Jr", WA: "0812", Tempat: "Jakarta, Aula" }]);
    });

    it("ignores columns that are completely empty but not unnamed data", async () => {
      await expect(decodeContactImport({ name: "p.csv", content: bytes("Nama,WA,\nAri,0812,") })).resolves.toEqual([{ Nama: "Ari", WA: "0812" }]);
      await expect(decodeContactImport({ name: "p.csv", content: bytes("Nama,WA,\nAri,0812,x") })).rejects.toThrow("headers cannot be empty");
    });
  });
});
