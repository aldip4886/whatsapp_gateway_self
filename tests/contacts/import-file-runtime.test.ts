import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

/** Vitest resolves the ES module build of xlsx, but the API runs under tsx with the CommonJS build. */
const SCRIPT = `
import XLSX from "xlsx";
import { decodeContactImport } from "./src/modules/contacts/domain/import-file.ts";
const sheet = XLSX.utils.aoa_to_sheet([["WA", "Tanggal"], [6281200000001, 46027]]);
sheet.B2.z = "m/d/yy";
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, sheet, "Peserta");
const content = new Uint8Array(XLSX.write(workbook, { type: "array", bookType: "xlsx" }));
decodeContactImport({ name: "p.xlsx", content }).then((rows) => process.stdout.write(JSON.stringify(rows)));
`;

it("reads Excel dates and long numbers in the runtime the API uses", () => {
  const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", SCRIPT], { encoding: "utf8" });

  expect(JSON.parse(output)).toEqual([{ WA: "6281200000001", Tanggal: "5 Januari 2026" }]);
}, 30_000);
