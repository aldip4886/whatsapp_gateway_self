import type { FormResult } from "./campaign-form.js";

const STATE_LABELS: Readonly<Record<string, string>> = {
  DRAFT: "Draft",
  SCHEDULED: "Terjadwal",
  QUEUED: "Menyiapkan antrean",
  RUNNING: "Sedang dikirim",
  PAUSED: "Dijeda",
  CANCELLED: "Dibatalkan",
  COMPLETED: "Selesai",
  FAILED: "Gagal dimulai",
};

export function stateLabel(state: string): string {
  return STATE_LABELS[state] ?? state;
}

const STATE_TONES: Readonly<Record<string, string>> = {
  COMPLETED: "green", RUNNING: "blue", QUEUED: "blue", SCHEDULED: "gold", PAUSED: "gold", FAILED: "red", CANCELLED: "red",
};

/** The chip colour for a state; empty for a neutral chip. */
export function stateTone(state: string): string {
  return STATE_TONES[state] ?? "";
}

/** States that change without the user doing anything. */
export function isInProgress(state: string): boolean {
  return state === "QUEUED" || state === "RUNNING";
}

/** Formats a time for a `datetime-local` field in the browser's time zone. */
export function localInputValue(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Reads a `datetime-local` value, which is in the browser's time zone, as an ISO UTC time. */
export function scheduleFromInput(value: string, now: Date = new Date()): FormResult<string> {
  const date = new Date(value);
  if (!value || !Number.isFinite(date.getTime())) return { ok: false, error: "Isi tanggal dan jam pengiriman." };
  if (date <= now) return { ok: false, error: "Waktu pengiriman harus di masa depan." };
  return { ok: true, payload: date.toISOString() };
}

/** For example "WIB (Asia/Jakarta)". */
export function timeZoneLabel(timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone, at: Date = new Date()): string {
  const short = new Intl.DateTimeFormat("id-ID", { timeZone, timeZoneName: "short" }).formatToParts(at).find(({ type }) => type === "timeZoneName")?.value;
  return short ? `${short} (${timeZone})` : timeZone;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "long", timeStyle: "short" });
}
