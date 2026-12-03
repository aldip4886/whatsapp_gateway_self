"use client";

import { useState } from "react";
import { createPreview, type ImportPreview } from "../lib/contact-import-api";
import { validateImportSelection } from "../lib/import-form";

export default function Page() {
  const [file, setFile] = useState<File | null>(null);
  const [phoneColumn, setPhoneColumn] = useState("phone");
  const [nameColumn, setNameColumn] = useState("name");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const check = validateImportSelection({ fileName: file?.name ?? "", phoneColumn, nameColumn });
    if (!file) { setError("Pilih file impor."); return; }
    if (check.valid === false) { setError(check.error); return; }
    setLoading(true); setError("");
    try { setPreview(await createPreview({ fileName: file.name, contentBase64: await readBase64(file), mapping: { phone: phoneColumn, ...(nameColumn.trim() ? { name: nameColumn } : {}) } })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Preview gagal dibuat."); } finally { setLoading(false); }
  }
  return <main style={{ maxWidth: 760, margin: "48px auto", fontFamily: "system-ui" }}><h1>Import kontak</h1><p>Unggah CSV atau XLSX untuk membuat preview.</p><form onSubmit={submit} style={{ display: "grid", gap: 16 }}><label>File kontak<input type="file" accept=".csv,.xlsx" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null); }} /></label><label>Kolom nomor WhatsApp<input value={phoneColumn} onChange={(event) => setPhoneColumn(event.target.value)} /></label><label>Kolom nama (opsional)<input value={nameColumn} onChange={(event) => setNameColumn(event.target.value)} /></label><button disabled={loading}>{loading ? "Membuat preview…" : "Buat preview"}</button></form>{error && <p role="alert">{error}</p>}{preview && <section aria-live="polite"><h2>Preview siap</h2><p>Total {preview.totalRows} baris. Valid {preview.validRows ?? 0}, duplikat {preview.duplicateRows ?? 0}, error {preview.errorRows ?? 0}.</p></section>}</main>;
}
function readBase64(file: File): Promise<string> { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error("File tidak dapat dibaca.")); reader.onload = () => resolve(String(reader.result).split(",")[1] ?? ""); reader.readAsDataURL(file); }); }
