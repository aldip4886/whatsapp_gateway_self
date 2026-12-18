"use client";

import { useState } from "react";
import { commitPreview, commitResultMessage, createPreview, type ImportPreview } from "../../lib/contact-import-api";
import { validateImportSelection } from "../../lib/import-form";
import { boundedPreviewRows } from "../../lib/preview-table";
import { readBase64 } from "../../lib/read-base64";

export default function Page() {
  const [file, setFile] = useState<File | null>(null);
  const [phoneColumn, setPhoneColumn] = useState("phone");
  const [nameColumn, setNameColumn] = useState("name");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [commitResult, setCommitResult] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const check = validateImportSelection({ fileName: file?.name ?? "", phoneColumn, nameColumn });
    if (!file) { setError("Pilih file impor."); return; }
    if (check.valid === false) { setError(check.error); return; }
    setLoading(true); setError("");
    setCommitResult(""); try { setPreview(await createPreview({ fileName: file.name, contentBase64: await readBase64(file), mapping: { phone: phoneColumn, ...(nameColumn.trim() ? { name: nameColumn } : {}) } })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Preview gagal dibuat."); } finally { setLoading(false); }
  }
  async function commit() {
    if (!preview) return; setLoading(true); setError("");
    try { setCommitResult(commitResultMessage(await commitPreview(preview.id))); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Commit gagal. Coba lagi dengan preview yang sama."); } finally { setLoading(false); }
  }
  return <main className="page"><header className="page-header"><div><h1>Import kontak</h1><p>Unggah CSV atau XLSX, periksa hasilnya, lalu simpan. Nomor ditulis seperti biasa, misalnya 0811…</p></div></header><form className="card" onSubmit={submit} style={{ maxWidth: 640 }}><label>File kontak<input type="file" accept=".csv,.xlsx" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null); setCommitResult(""); }} /></label><label>Kolom nomor WhatsApp<input value={phoneColumn} onChange={(event) => setPhoneColumn(event.target.value)} /></label><label>Kolom nama (opsional)<input value={nameColumn} onChange={(event) => setNameColumn(event.target.value)} /></label><button disabled={loading}>{loading ? "Memproses…" : "Buat preview"}</button></form>{error && <p role="alert">{error}</p>}{preview && <section aria-live="polite" style={{ display: "grid", gap: 12 }}><h2>Preview siap</h2><p>Total {preview.totalRows} baris. Valid {preview.validRows ?? 0}, duplikat {preview.duplicateRows ?? 0}, error {preview.errorRows ?? 0}.</p><button className="primary" style={{ justifySelf: "start" }} onClick={commit} disabled={loading || commitResult !== ""}>{loading ? "Memproses…" : commitResult ? "Sudah di-commit" : "Commit import"}</button>{commitResult && <p role="status" style={{ fontWeight: 600 }}>{commitResult}</p>}<div className="table-wrap"><table><thead><tr><th>Baris</th><th>Status</th><th>Nomor</th><th>Catatan</th></tr></thead><tbody>{boundedPreviewRows(preview.rows ?? []).map((row) => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td><span className={`chip ${row.status === "VALID" ? "green" : row.status === "DUPLICATE" ? "gold" : "red"}`}>{row.status}</span></td><td>{row.phoneE164 ?? "—"}</td><td>{row.errors?.map((error) => error.message).join(", ") ?? ""}</td></tr>)}</tbody></table></div></section>}</main>;
}
