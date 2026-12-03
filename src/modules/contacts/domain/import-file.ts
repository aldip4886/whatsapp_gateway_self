import * as XLSX from "xlsx";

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
  const workbook = XLSX.read(content, { type: "array", cellFormula: true });
  const visibleIndex = workbook.Workbook?.Sheets?.findIndex((sheet) => sheet.Hidden === 0) ?? 0;
  const sheetName = workbook.SheetNames[visibleIndex < 0 ? 0 : visibleIndex];
  if (!sheetName) throw new Error("Import workbook has no sheets.");
  const sheet = workbook.Sheets[sheetName]!;
  if (Object.values(sheet).some((cell) => typeof cell === "object" && cell !== null && "f" in cell)) {
    throw new Error("Import workbook must not contain formulas.");
  }
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", raw: false })
    .map((row) => row.map((value) => String(value)));
  return rowsToRecords(rows);
}

function rowsToRecords(rows: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<Record<string, string>> {
  const [headerRow, ...dataRows] = rows;
  if (!headerRow || headerRow.length === 0) throw new Error("Import file must include a header row.");
  const headers = headerRow.map((header, index) => (index === 0 ? header.replace(/^\uFEFF/, "") : header).trim());
  if (headers.some((header) => !header)) throw new Error("Import file headers cannot be empty.");
  if (new Set(headers).size !== headers.length) throw new Error("Import file headers must be unique.");
  return dataRows
    .filter((row) => row.some((cell) => cell.trim() !== ""))
    .map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ""])));
}

function parseCsv(content: string): string[][] {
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
    } else if (character === ",") {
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
