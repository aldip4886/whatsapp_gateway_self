"use client";

import { rowNote, type ParticipantCounts, type ParticipantRow } from "../../lib/participant-list-api.js";

type Props = {
  counts: ParticipantCounts;
  rows: readonly ParticipantRow[];
  columns: readonly string[];
  hasConsentColumn: boolean;
};

const STATUS_LABELS: Readonly<Record<ParticipantRow["status"], string>> = {
  VALID: "Masuk daftar",
  DUPLICATE: "Ganda",
  REFUSED: "Tidak bersedia",
  INVALID: "Bermasalah",
};

export function PreviewResult({ counts, rows, columns, hasConsentColumn }: Props) {
  const unreachable = counts.withoutConsent + counts.optedOut;
  return (
    <section aria-label="Hasil pemeriksaan file" style={{ display: "grid", gap: 8 }}>
      <h2>Hasil pemeriksaan</h2>
      <p>
        {counts.valid} dari {counts.total} baris masuk daftar. Ganda: {counts.duplicate}. Tidak bersedia: {counts.refused}. Bermasalah: {counts.invalid}. Nomor dilengkapi: {counts.adjusted}.
      </p>
      <p>
        <strong>{counts.withConsent} peserta bisa dikirimi pesan.</strong>
        {unreachable > 0 && ` ${unreachable} tidak akan dikirimi: ${counts.withoutConsent} belum ada persetujuan, ${counts.optedOut} pernah berhenti berlangganan.`}
      </p>
      {!hasConsentColumn && counts.withoutConsent > 0 && <p>Tambahkan kolom persetujuan di file, misalnya &quot;Bersedia dihubungi via WhatsApp&quot; berisi Ya atau Tidak sesuai jawaban peserta.</p>}
      {columns.length > 0 && <p>Kolom untuk isi pesan: {columns.join(", ")}.</p>}
      <div style={{ overflowX: "auto" }}>
        <table>
          <caption style={{ textAlign: "left" }}>{rows.length < counts.total ? `${rows.length} dari ${counts.total} baris; yang perlu diperiksa di atas` : "Baris yang perlu diperiksa ada di atas"}</caption>
          <thead><tr><th scope="col">Baris</th><th scope="col">Nama</th><th scope="col">Nomor di file</th><th scope="col">Nomor dipakai</th><th scope="col">Status</th><th scope="col">Keterangan</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.rowNumber}>
                <td>{row.rowNumber}</td>
                <td>{row.name ?? "—"}</td>
                <td>{row.phoneInput || "—"}</td>
                <td>{row.phoneE164 ?? "—"}</td>
                <td>{STATUS_LABELS[row.status]}</td>
                <td>{rowNote(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
