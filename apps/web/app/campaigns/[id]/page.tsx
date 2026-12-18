"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  approveCampaign,
  controlCampaign,
  getCampaignReport,
  getCampaignView,
  scheduleCampaign,
  sendCampaign,
  type CampaignReport,
  type CampaignView,
} from "../../../lib/campaign-control-api.js";
import { formatDateTime, isInProgress, stateLabel, stateTone, timeZoneLabel } from "../../../lib/campaign-status.js";
import { CampaignActions, type CampaignCommand } from "./campaign-actions.js";
import { DeliveryReport } from "./delivery-report.js";

const REFRESH_INTERVAL_MS = 5_000;

const NOT_STARTED: ReadonlySet<string> = new Set(["DRAFT", "SCHEDULED", "FAILED"]);

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Terjadi kesalahan.";
}

async function execute(id: string, command: CampaignCommand): Promise<string> {
  switch (command.action) {
    case "send": {
      const { queued, suppressed } = await sendCampaign(id);
      return `${queued} pesan masuk antrean kirim.${suppressed > 0 ? ` ${suppressed} penerima dilewati karena tidak ada persetujuan.` : ""}`;
    }
    case "schedule":
      await scheduleCampaign(id, command.scheduledAt);
      return `Campaign dijadwalkan ${formatDateTime(command.scheduledAt)} ${timeZoneLabel()}.`;
    case "approve":
      await approveCampaign(id);
      return "Campaign disetujui.";
    case "resume": {
      const { state } = await controlCampaign(id, "resume");
      return state === "SCHEDULED" ? "Campaign kembali ke jadwalnya." : "Pengiriman dilanjutkan.";
    }
    case "pause":
      await controlCampaign(id, "pause");
      return "Campaign dijeda.";
    case "cancel":
      await controlCampaign(id, "cancel");
      return "Campaign dibatalkan.";
  }
}

export default function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const [campaign, setCampaign] = useState<CampaignView | null>(null);
  const [report, setReport] = useState<CampaignReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const [reportError, setReportError] = useState("");
  const latestLoad = useRef(0);
  const message = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    latestLoad.current += 1;
    const request = latestLoad.current;
    // A slower, older response must not replace a newer one.
    const isCurrent = (): boolean => request === latestLoad.current;
    const view = await getCampaignView(id);
    if (!isCurrent()) return;
    setCampaign(view);
    if (!view.actions.includes("report") || NOT_STARTED.has(view.state)) { setReport(null); return; }
    // Controls stay usable when only the report fails.
    try {
      const results = await getCampaignReport(id);
      if (!isCurrent()) return;
      setReport(results);
      setReportError("");
    } catch (cause) {
      if (isCurrent()) setReportError(errorMessage(cause));
    }
  }, [id]);

  useEffect(() => { load().catch((cause: unknown) => setError(errorMessage(cause))); }, [load]);

  const refreshes = campaign !== null && isInProgress(campaign.state);
  useEffect(() => {
    if (!refreshes) return undefined;
    // A failed refresh keeps the last known figures; the next one tries again.
    const timer = setInterval(() => { load().catch(() => undefined); }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refreshes, load]);

  async function run(command: CampaignCommand | null) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (command) setStatus(await execute(id, command));
    } catch (cause) {
      setError(errorMessage(cause));
    }
    // Reload after failures too: the state may have changed meanwhile.
    await load().catch((cause: unknown) => setError(errorMessage(cause)));
    setBusy(false);
    // The pressed button may be gone, so move focus to the outcome.
    if (command) message.current?.focus();
  }

  return (
    <main className="page">
      <p><a href="/campaigns">← Semua campaign</a></p>
      <div ref={message} tabIndex={-1} style={{ outline: "none" }}>
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
      </div>
      {!campaign ? !error && <p aria-busy="true">Memuat…</p> : (
        <>
          <h1>{campaign.name}</h1>
          <section className="card" style={{ display: "grid", gap: 14 }}>
          <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 16px", margin: 0 }}>
            <dt>Status</dt><dd style={{ margin: 0 }}><span className={`chip ${stateTone(campaign.state)}`}>{stateLabel(campaign.state)}</span></dd>
            <dt>Penerima</dt><dd style={{ margin: 0 }}>{campaign.recipientCount.toLocaleString("id-ID")}</dd>
            {campaign.scheduledAt && <><dt>{campaign.state === "SCHEDULED" ? "Jadwal" : "Waktu mulai"}</dt><dd style={{ margin: 0 }}>{formatDateTime(campaign.scheduledAt)} {timeZoneLabel()}</dd></>}
            <dt>Pesan</dt><dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{messageSummary(campaign)}</dd>
          </dl>
          {campaign.failureReason && <p role="alert">Campaign gagal dimulai: {campaign.failureReason} Buat draft baru untuk mencoba lagi.</p>}
          {campaign.needsApproval && <p>Campaign dengan lebih dari {campaign.approvalThreshold.toLocaleString("id-ID")} penerima perlu disetujui administrator sebelum dikirim atau dijadwalkan.</p>}
          <CampaignActions key={campaign.state} campaign={campaign} busy={busy} onCommand={(command) => void run(command)} />
          </section>
          {reportError && <p role="alert">Laporan gagal dimuat: {reportError}</p>}
          {report && <section className="card"><DeliveryReport report={report} campaignId={campaign.id} refreshes={refreshes} busy={busy} onRefresh={() => void run(null)} /></section>}
        </>
      )}
    </main>
  );
}

function messageSummary({ message }: CampaignView): string {
  if (message.kind === "text") return message.body;
  if (message.kind === "template") return `Template ${message.templateId} (${message.language})`;
  return `Media: ${message.url}${message.caption ? `\n${message.caption}` : ""}`;
}
