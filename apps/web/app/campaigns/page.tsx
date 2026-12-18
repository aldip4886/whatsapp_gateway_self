"use client";

import { useEffect, useState } from "react";
import { listCampaigns } from "../../lib/campaign-control-api.js";
import type { CampaignDetailView } from "../../lib/campaign-form.js";
import { formatDateTime, stateLabel, stateTone } from "../../lib/campaign-status.js";

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<readonly CampaignDetailView[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    listCampaigns().then(setCampaigns, (cause: unknown) => setError(cause instanceof Error ? cause.message : "Daftar campaign gagal dimuat."));
  }, []);

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>Campaign</h1>
          <p>Pesan massal berbasis template yang disetujui Meta. Hanya peserta yang memberi persetujuan yang dikirimi.</p>
        </div>
        <a className="button" href="/campaigns/editor">+ Buat campaign</a>
      </header>
      {error && <p role="alert">{error}</p>}
      {!campaigns && !error && <div className="card" role="status" aria-busy="true" aria-label="Memuat" style={{ display: "grid", gap: 10 }}>{[1, 2, 3].map((key) => <div key={key} className="skeleton" style={{ height: 32 }} />)}</div>}
      {campaigns?.length === 0 && <p className="card">Belum ada campaign. Mulai dengan tombol Buat campaign.</p>}
      {campaigns && campaigns.length > 0 && (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table>
            <caption style={{ textAlign: "left", padding: "12px 16px", color: "var(--muted)" }}>100 campaign yang terakhir diubah</caption>
            <thead><tr><th scope="col">Nama</th><th scope="col">Status</th><th scope="col">Penerima</th><th scope="col">Jadwal atau mulai</th><th scope="col">Terakhir diubah</th></tr></thead>
            <tbody>
              {campaigns.map((campaign) => (
                <tr key={campaign.id}>
                  <td><a href={`/campaigns/${campaign.id}`}>{campaign.name}</a></td>
                  <td><span className={`chip ${stateTone(campaign.state)}`}>{stateLabel(campaign.state)}</span></td>
                  <td>{campaign.recipientCount.toLocaleString("id-ID")}</td>
                  <td>{campaign.scheduledAt ? formatDateTime(campaign.scheduledAt) : "—"}</td>
                  <td>{formatDateTime(campaign.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
