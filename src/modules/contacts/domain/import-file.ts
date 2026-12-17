// The default import works in both module builds; under Node the namespace import lacks SSF.
import XLSX from "xlsx";

export type ContactImportFile = {
  name: string;
  content: Uint8Array;
};

export async function decodeContactImport(file: ContactImportFile): Promise<ReadonlyArray<Record<string, string>>> {
  if (file.content.length === 0) throw new Error("Import file is empty.");
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (extension === "csv") return rowsToRecords(parseCsv(new TextDecoder().decode(file.content)));
  if (extension === "xlsx") return decodeXlsx(file.content);
  throw new Error("Import file must be CSV or XLSX.");
}

function decodeXlsx(content: Uint8Array): ReadonlyArray<Record<string, string>> {
  const workbook = XLSX.read(content, { type: "array", cellFormula: true, cellNF: true });
  const visibleIndex = workbook.Workbook?.Sheets?.findIndex((sheet) => sheet.Hidden === 0) ?? 0;
  const sheetName = workbook.SheetNames[visibleIndex < 0 ? 0 : visibleIndex];
  if (!sheetName) throw new Error("Import workbook has no sheets.");
  const sheet = workbook.Sheets[sheetName]!;
  if (Object.values(sheet).some((cell) => typeof cell === "object" && cell !== null && "f" in cell)) {
    throw new Error("Import workbook must not contain formulas.");
  }
  const date1904 = workbook.Workbook?.WBProps?.date1904 === true;
  for (const cell of Object.values(sheet) as XLSX.CellObject[]) {
    if (cell?.t === "n" && typeof cell.v === "number") cell.w = numberText(cell, cell.v, date1904);
  }
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false })
    .map((row) => row.map((value) => String(value)));
  return rowsToRecords(rows);
}

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** Elapsed time such as [h]:mm, which SheetJS also reports as a date format. */
const DURATION_FORMAT = /\[[hms]+\]/i;

/** Dates and times in Indonesian, long numbers with all their digits, anything else as Excel displays it. */
function numberText(cell: XLSX.CellObject, value: number, date1904: boolean): string {
  if (typeof cell.z === "string" && XLSX.SSF.is_date(cell.z) && !DURATION_FORMAT.test(cell.z)) {
    const date = XLSX.SSF.parse_date_code(value, { date1904 });
    if (date) {
      const time = `${String(date.H).padStart(2, "0")}.${String(date.M).padStart(2, "0")}`;
      if (value < 1) return time;
      return `${date.d} ${MONTHS[date.m - 1]} ${date.y}${Number.isInteger(value) ? "" : ` ${time}`}`;
    }
  }
  const displayed = cell.w ?? String(value);
  return Number.isSafeInteger(value) && /E\+/i.test(displayed) ? String(value) : displayed;
}

/** Excel writes semicolons where the comma is the decimal separator, as in Indonesia. */
function csvDelimiter(content: string): "," | ";" {
  const header = (content.split("\n", 1)[0] ?? "").replace(/"[^"]*"/g, "");
  return header.split(";").length > header.split(",").length ? ";" : ",";
}

function rowsToRecords(rows: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<Record<string, string>> {
  const [headerRow, ...dataRows] = rows;
  if (!headerRow || headerRow.length === 0) throw new Error("Import file must include a header row.");
  const headers = headerRow.map((header, index) => (index === 0 ? header.replace(/^\uFEFF/, "") : header).trim());
  const used = headers.flatMap((header, index) => header || dataRows.some((row) => row[index]?.trim()) ? [index] : []);
  if (used.some((index) => !headers[index])) throw new Error("Import file headers cannot be empty.");
  if (new Set(used.map((index) => headers[index])).size !== used.length) throw new Error("Import file headers must be unique.");
  return dataRows
    .filter((row) => row.some((cell) => cell.trim() !== ""))
    .map((row) => Object.fromEntries(used.map((index) => [headers[index]!, row[index] ?? ""])));
}

function parseCsv(content: string): string[][] {
  const delimiter = csvDelimiter(content);
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]!;
    if (quoted) {
      if (character === '"' && content[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        value += character;
      }
      continue;
    }
    if (character === '"') {
      if (value !== "") throw new Error("Invalid CSV input.");
      quoted = true;
    } else if (character === delimiter) {
      row.push(value);
      value = "";
    } else if (character === "\n") {
      row.push(value.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error("Invalid CSV input.");
  if (value !== "" || row.length > 0) {
    row.push(value.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
}
