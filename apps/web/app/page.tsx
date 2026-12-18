"use client";

import { useEffect, useState } from "react";
import { listAccountEvents, type AccountEvent } from "../lib/account-events-api";
import { campaignTotals, formatNumber, listCampaignMetrics, listQueues, queueHealth, type CampaignMetrics, type QueueSummary } from "../lib/dashboard-api";
import { listConversations } from "../lib/inbox-api";
import { loadSession } from "../lib/session-api";

type Loaded<T> = { value: T } | { error: string } | null;

/** Loads one panel once `isAllowed`; a panel the role cannot see is never requested. */
function useLoad<T>(load: () => Promise<T>, isAllowed: boolean): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>(null);
  useEffect(() => {
    if (!isAllowed) return undefined;
    let isCurrent = true;
    load().then((value) => { if (isCurrent) setState({ value }); }, (cause: unknown) => {
      if (isCurrent) setState({ error: cause instanceof Error ? cause.message : "Gagal dimuat." });
    });
    return () => { isCurrent = false; };
    // The loaders are module functions and never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAllowed]);
  return state;
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "accent" | "gold" }) {
  return (
    <div className={`stat ${tone ?? ""}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {note && <small>{note}</small>}
    </div>
  );
}

function Skeletons({ count }: { count: number }) {
  return <div className="stats" role="status" aria-busy="true" aria-label="Memuat">{Array.from({ length: count }, (_, index) => <div key={index} className="stat"><div className="skeleton" style={{ height: 48 }} /></div>)}</div>;
}

function CampaignTable({ metrics: all }: { metrics: readonly CampaignMetrics[] }) {
  // Drafts and scheduled campaigns have no results yet.
  const metrics = all.filter(({ recipientCount }) => recipientCount > 0);
  if (metrics.length === 0) return <p>Belum ada campaign yang dikirim dalam 90 hari terakhir.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Campaign</th><th>Penerima</th><th>Terkirim</th><th>Diterima</th><th>Dibaca</th><th>Balasan</th></tr></thead>
        <tbody>
          {metrics.map((metric) => (
            <tr key={metric.campaignId}>
              <td><a href={`/campaigns/${encodeURIComponent(metric.campaignId)}`}>{metric.campaignName}</a></td>
              <td>{formatNumber(metric.recipientCount)}</td>
              <td>{formatNumber(metric.sent)}</td>
              <td style={{ minWidth: 140 }}>
                {metric.deliveryRate}%
                <div className="bar" aria-hidden="true"><span style={{ width: `${Math.min(100, metric.deliveryRate)}%` }} /></div>
              </td>
              <td>{metric.readRate}%</td>
              <td>{formatNumber(metric.replies)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EVENT_TONES: Readonly<Record<string, string>> = { RESTRICTED: "red", DISABLED: "red", FLAGGED: "red", APPROVED: "green", GREEN: "green", YELLOW: "gold", RED: "red" };

function AccountEvents({ events }: { events: readonly AccountEvent[] }) {
  if (events.length === 0) return <p>Tidak ada perubahan status akun WhatsApp.</p>;
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
      {events.slice(0, 6).map((event) => (
        <li key={event.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span><span className={`chip ${EVENT_TONES[event.event] ?? ""}`}>{event.event}</span> {event.field.replaceAll("_", " ")}</span>
          <small>{new Date(event.occurredAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</small>
        </li>
      ))}
    </ul>
  );
}

export default function DashboardPage() {
  const [permissions, setPermissions] = useState<readonly string[] | null>(null);
  useEffect(() => {
    loadSession().then((session) => setPermissions(session?.permissions ?? []), () => setPermissions([]));
  }, []);
  const can = (permission: string) => permissions?.includes(permission) ?? false;
  const campaigns = useLoad(() => listCampaignMetrics(), can("analytics:read"));
  const queues = useLoad<readonly QueueSummary[]>(listQueues, can("operations:read"));
  const events = useLoad(listAccountEvents, can("operations:read"));
  const waiting = useLoad(() => listConversations({ search: "", page: 1, view: "waiting" }), can("conversation:read"));
  const unassigned = useLoad(() => listConversations({ search: "", page: 1, view: "unassigned" }), can("conversation:read"));
  // Roles without the dashboard are sent to their first page by the navigation.
  if (permissions !== null && !can("analytics:read")) return null;

  const totals = campaigns && "value" in campaigns ? campaignTotals(campaigns.value) : null;
  const health = queues && "value" in queues ? queueHealth(queues.value) : null;
  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>Dashboard</h1>
          <p>Ringkasan pengiriman pesan 90 hari terakhir dan percakapan dengan peserta.</p>
        </div>
        {health && <span className={`chip ${health.tone}`} role="status">{health.text}</span>}
      </header>

      {campaigns && "error" in campaigns && <p role="alert">{campaigns.error}</p>}
      {!campaigns ? <Skeletons count={4} /> : totals && (
        <div className="stats">
          <Stat label="Pesan terkirim" value={formatNumber(totals.sent)} note={`dari ${formatNumber(totals.recipients)} penerima di ${totals.campaigns} campaign`} tone="accent" />
          <Stat label="Tingkat diterima" value={`${totals.deliveryRate}%`} note={`${formatNumber(totals.delivered)} pesan sampai ke HP peserta`} />
          <Stat label="Tingkat dibaca" value={`${totals.readRate}%`} note={`${formatNumber(totals.read)} pesan dibuka`} />
          <Stat label="Balasan peserta" value={formatNumber(totals.replies)} note={`${formatNumber(totals.suppressed)} dilewati karena tanpa persetujuan`} tone="gold" />
        </div>
      )}

      {(waiting && "value" in waiting) || (unassigned && "value" in unassigned) ? (
        <div className="stats">
          {waiting && "value" in waiting && <Stat label="Menunggu balasan tim" value={formatNumber(waiting.value.total)} note="Percakapan terbuka yang belum dibalas" />}
          {unassigned && "value" in unassigned && <Stat label="Belum ditangani" value={formatNumber(unassigned.value.total)} note="Belum ada penanggung jawabnya" />}
        </div>
      ) : null}

      <div className="grid-2">
        {totals && campaigns && "value" in campaigns && (
          <section className="card" aria-labelledby="campaigns-title" style={{ gridColumn: "1 / -1" }}>
            <h2 id="campaigns-title">Hasil per campaign</h2>
            <CampaignTable metrics={campaigns.value} />
          </section>
        )}
        {totals && totals.failureReasons.length > 0 && (
          <section className="card" aria-labelledby="reasons-title">
            <h2 id="reasons-title">Alasan gagal terbanyak</h2>
            <ol style={{ margin: 0, display: "grid", gap: 6 }}>
              {totals.failureReasons.map(({ reason, count }) => <li key={reason}>{reason} <span className="chip red">{formatNumber(count)}</span></li>)}
            </ol>
          </section>
        )}
        {events && "value" in events && (
          <section className="card" aria-labelledby="events-title">
            <h2 id="events-title">Status akun WhatsApp</h2>
            <AccountEvents events={events.value} />
          </section>
        )}
      </div>
    </main>
  );
}
