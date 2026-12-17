"use client";

import { reportCsvUrl, type CampaignReport } from "../../../lib/campaign-control-api.js";

type Props = {
  report: CampaignReport;
  campaignId: string;
  refreshes: boolean;
  busy: boolean;
  onRefresh: () => void;
};

const percent = (value: number): string => `${value.toLocaleString("id-ID")}%`;

export function DeliveryReport({ report, campaignId, refreshes, busy, onRefresh }: Props) {
  const rows = [
    { label: "Terkirim", count: report.sent, note: `dari ${report.recipientCount.toLocaleString("id-ID")} penerima` },
    { label: "Sampai", count: report.delivered, note: `${percent(report.deliveryRate)} dari yang terkirim` },
    { label: "Dibaca", count: report.read, note: `${percent(report.readRate)} dari yang sampai; tidak termasuk penerima yang mematikan tanda baca` },
    { label: "Balasan", count: report.replies, note: `${percent(report.replyRate)} penerima yang menerima pesan membalas` },
    { label: "Gagal", count: report.failed, note: "ditolak WhatsApp atau gagal dikirim" },
    { label: "Dilewati", count: report.suppressed, note: "tanpa persetujuan atau sudah berhenti berlangganan" },
    { label: "Dibatalkan", count: report.cancelled, note: "campaign dihentikan sebelum giliran mereka" },
    { label: "Menunggu", count: report.pending, note: "belum dikirim, atau hasilnya belum diketahui" },
  ];

  return (
    <section aria-labelledby="report-title" style={{ display: "grid", gap: 8 }}>
      <h2 id="report-title">Laporan pengiriman</h2>
      <div style={{ display: "flex", gap: 16, alignItems: "center" }}>
        <button type="button" disabled={busy} onClick={onRefresh}>Muat ulang</button>
        <a href={reportCsvUrl(campaignId)} download>Unduh CSV</a>
        {refreshes && <small>Diperbarui otomatis setiap 5 detik.</small>}
      </div>
      <table>
        <thead><tr><th scope="col">Hasil</th><th scope="col">Jumlah</th><th scope="col">Keterangan</th></tr></thead>
        <tbody>
          {rows.map(({ label, count, note }) => (
            <tr key={label}><th scope="row" style={{ textAlign: "left" }}>{label}</th><td>{count.toLocaleString("id-ID")}</td><td>{note}</td></tr>
          ))}
        </tbody>
      </table>
      {report.failureReasons.length > 0 && (
        <>
          <h3>Alasan gagal</h3>
          <ul>
            {report.failureReasons.map(({ reason, count }) => <li key={reason}>{reason} — {count.toLocaleString("id-ID")} penerima</li>)}
          </ul>
        </>
      )}
    </section>
  );
}
