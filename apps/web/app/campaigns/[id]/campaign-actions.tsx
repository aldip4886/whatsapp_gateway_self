"use client";

import { useState } from "react";
import type { CampaignView } from "../../../lib/campaign-control-api.js";
import { localInputValue, scheduleFromInput, timeZoneLabel } from "../../../lib/campaign-status.js";

export type CampaignCommand =
  | { action: "send" | "approve" | "pause" | "resume" | "cancel" }
  | { action: "schedule"; scheduledAt: string };

type Props = {
  campaign: CampaignView;
  busy: boolean;
  onCommand: (command: CampaignCommand) => void;
};

const SIMPLE_ACTIONS = [
  { action: "approve", label: "Setujui campaign" },
  { action: "pause", label: "Jeda" },
  { action: "resume", label: "Lanjutkan" },
] as const;

/** Offers only what the server says this user can do now; sending and cancelling ask first. */
export function CampaignActions({ campaign, busy, onCommand }: Props) {
  const [confirming, setConfirming] = useState<"send" | "cancel" | null>(null);
  const [time, setTime] = useState("");
  const [timeError, setTimeError] = useState("");
  const allows = (action: CampaignView["actions"][number]): boolean => campaign.actions.includes(action);
  const recipients = `${campaign.recipientCount.toLocaleString("id-ID")} penerima`;

  function schedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = scheduleFromInput(time);
    if (result.ok === false) { setTimeError(result.error); return; }
    setTimeError("");
    onCommand({ action: "schedule", scheduledAt: result.payload });
  }

  function confirm(action: "send" | "cancel") {
    setConfirming(null);
    onCommand({ action });
  }

  if (confirming) {
    return (
      <div role="group" aria-label="Konfirmasi" style={{ display: "grid", gap: 8, padding: 12, border: "1px solid #b26a00" }}>
        <p style={{ margin: 0 }}>
          {confirming === "send"
            ? `Kirim "${campaign.name}" ke ${recipients} sekarang? Penerima tanpa persetujuan akan dilewati. Pesan yang sudah terkirim tidak bisa ditarik.`
            : `Batalkan "${campaign.name}" untuk ${recipients}? Pesan yang belum terkirim tidak akan dikirim, dan campaign ini tidak bisa dilanjutkan lagi.`}
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" disabled={busy} onClick={() => confirm(confirming)}>{confirming === "send" ? `Ya, kirim ke ${recipients}` : "Ya, batalkan campaign"}</button>
          <button type="button" autoFocus onClick={() => setConfirming(null)}>Kembali</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {allows("edit") && <a href={`/campaigns/editor?id=${campaign.id}`}>Edit draft</a>}
        {SIMPLE_ACTIONS.filter(({ action }) => allows(action)).map(({ action, label }) => (
          <button key={action} type="button" disabled={busy} onClick={() => onCommand({ action })}>{label}</button>
        ))}
        {allows("send") && <button type="button" disabled={busy} onClick={() => setConfirming("send")}>Kirim sekarang…</button>}
        {allows("cancel") && <button type="button" disabled={busy} onClick={() => setConfirming("cancel")}>Batalkan campaign…</button>}
      </div>
      {allows("schedule") && (
        <form onSubmit={schedule} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <label>
            Waktu pengiriman, {timeZoneLabel()}{" "}
            <input type="datetime-local" value={time} min={localInputValue(new Date())} aria-invalid={timeError !== ""} aria-describedby={timeError ? "schedule-error" : undefined} onChange={(event) => { setTime(event.target.value); setTimeError(""); }} />
          </label>
          <button disabled={busy}>Jadwalkan</button>
          {timeError && <p id="schedule-error" role="alert" style={{ margin: 0 }}>{timeError}</p>}
        </form>
      )}
    </div>
  );
}
