export function validateImportSelection(input: { fileName: string; phoneColumn: string; nameColumn?: string }): { valid: true } | { valid: false; error: string } {
  if (!/\.(csv|xlsx)$/i.test(input.fileName)) return { valid: false, error: "Pilih file CSV atau XLSX." };
  if (!input.phoneColumn.trim()) return { valid: false, error: "Kolom nomor WhatsApp wajib diisi." };
  return { valid: true };
}
