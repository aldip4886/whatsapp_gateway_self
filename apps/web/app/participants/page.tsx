"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteParticipantList,
  listParticipantLists,
  previewParticipants,
  saveParticipants,
  type ParticipantFile,
  type ParticipantList,
  type ParticipantMapping,
  type ParticipantPreview,
} from "../../lib/participant-list-api.js";
import { readBase64 } from "../../lib/read-base64.js";
import { ColumnMapping } from "./column-mapping.js";
import { PreviewResult } from "./preview-result.js";
import { SavedLists } from "./saved-lists.js";

/** Largest file the API accepts after base64 encoding. */
const MAX_FILE_BYTES = 5_000_000;

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

export default function ParticipantsPage() {
  const [lists, setLists] = useState<readonly ParticipantList[]>([]);
  const [file, setFile] = useState<ParticipantFile | null>(null);
  const [preview, setPreview] = useState<ParticipantPreview | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const loadLists = useCallback(async () => setLists(await listParticipantLists()), []);

  const run = useCallback(async (task: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await task();
    } catch (cause) {
      setError(errorMessage(cause, fallback));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void run(loadLists, "Daftar peserta gagal dimuat."); }, [loadLists, run]);

  function chooseFile(chosen: File | undefined) {
    setFile(null);
    setPreview(null);
    setError("");
    setStatus("");
    if (!chosen) return;
    if (chosen.size > MAX_FILE_BYTES) { setError("Ukuran file maksimal 5 MB."); return; }
    void run(async () => {
      const read = { fileName: chosen.name, contentBase64: await readBase64(chosen) };
      setPreview(await previewParticipants(read));
      setFile(read);
      setName(chosen.name.replace(/\.[^.]+$/, "").slice(0, 100));
    }, "File gagal dibaca.");
  }

  function changeMapping(mapping: ParticipantMapping) {
    if (!file) return;
    void run(async () => setPreview(await previewParticipants(file, mapping)), "File gagal dibaca.");
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mapping = preview?.mapping;
    if (!file || !mapping) return;
    void run(async () => {
      const saved = await saveParticipants({ ...file, name, mapping });
      setFile(null);
      setPreview(null);
      if (fileInput.current) fileInput.current.value = "";
      await loadLists();
      setStatus(`Daftar "${saved.name}" tersimpan: ${saved.participantCount} peserta, ${saved.consentsRecorded} persetujuan baru dicatat. Pilih daftar ini sebagai audiens saat membuat draft campaign.`);
    }, "Daftar peserta gagal disimpan.");
  }

  function remove(id: string) {
    void run(async () => {
      await deleteParticipantList(id);
      await loadLists();
      setStatus("Daftar peserta dihapus. Campaign yang sudah dibuat tidak berubah.");
    }, "Daftar peserta gagal dihapus.");
  }

  return (
    <main style={{ maxWidth: 960, margin: "48px auto", fontFamily: "system-ui", display: "grid", gap: 24 }}>
      <section style={{ display: "grid", gap: 16 }}>
        <h1>Daftar peserta</h1>
        <p>Unggah daftar peserta pelatihan (XLSX atau CSV, maksimal 10.000 baris). Judul kolom harus ada di baris pertama. Setiap kolom, misalnya nama pelatihan dan tanggal, bisa dipakai di isi pesan.</p>
        <label>File peserta{" "}<input ref={fileInput} type="file" accept=".csv,.xlsx" disabled={busy} onChange={(event) => chooseFile(event.target.files?.[0])} /></label>
        {busy && <p aria-busy="true">Memproses…</p>}
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
        {file && preview && (
          <>
            <ColumnMapping headers={preview.headers} mapping={preview.mapping} disabled={busy} onChange={changeMapping} />
            {preview.counts && <PreviewResult counts={preview.counts} rows={preview.rows} columns={preview.columns} hasConsentColumn={preview.mapping?.consent !== undefined} />}
            {preview.counts && preview.counts.valid > 0 && (
              <form onSubmit={save} style={{ display: "flex", gap: 8, alignItems: "end" }}>
                <label>Nama daftar{" "}<input value={name} required maxLength={100} onChange={(event) => setName(event.target.value)} /></label>
                <button disabled={busy}>Simpan {preview.counts.valid} peserta</button>
              </form>
            )}
          </>
        )}
      </section>
      <SavedLists lists={lists} disabled={busy} onRemove={remove} />
    </main>
  );
}
