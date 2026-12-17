"use client";

import { useEffect, useState } from "react";
import { listCampaigns } from "../../lib/campaign-control-api.js";
import type { CampaignDetailView } from "../../lib/campaign-form.js";
import { formatDateTime, stateLabel } from "../../lib/campaign-status.js";

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<readonly CampaignDetailView[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    listCampaigns().then(setCampaigns, (cause: unknown) => setError(cause instanceof Error ? cause.message : "Daftar campaign gagal dimuat."));
  }, []);

  return (
    <main style={{ maxWidth: 960, margin: "48px auto", fontFamily: "system-ui", display: "grid", gap: 16 }}>
      <h1>Campaign</h1>
      <p><a href="/campaigns/editor">+ Buat draft campaign</a></p>
      {error && <p role="alert">{error}</p>}
      {!campaigns && !error && <p aria-busy="true">Memuat…</p>}
      {campaigns?.length === 0 && <p>Belum ada campaign.</p>}
      {campaigns && campaigns.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table>
            <caption style={{ textAlign: "left" }}>100 campaign yang terakhir diubah</caption>
            <thead><tr><th scope="col">Nama</th><th scope="col">Status</th><th scope="col">Penerima</th><th scope="col">Jadwal atau mulai</th><th scope="col">Terakhir diubah</th></tr></thead>
            <tbody>
              {campaigns.map((campaign) => (
                <tr key={campaign.id}>
                  <td><a href={`/campaigns/${campaign.id}`}>{campaign.name}</a></td>
                  <td>{stateLabel(campaign.state)}</td>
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
