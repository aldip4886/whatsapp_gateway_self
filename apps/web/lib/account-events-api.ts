import { requestJson } from "./http.js";

export type AccountEvent = {
  id: string;
  wabaProviderAccountId: string;
  field: string;
  event: string;
  details: unknown;
  occurredAt: string;
};

export type AccountAlert = {
  id: string;
  severity: "critical" | "warning";
  message: string;
  occurredAt: string;
};

const ALERT_WINDOW_MS = 30 * 24 * 60 * 60 * 1_000;

/** Meta event names (by webhook field) that admins must act on; anything else is informational. */
const ALERTS: Record<string, Record<string, { severity: AccountAlert["severity"]; message: string }>> = {
  account_update: {
    ACCOUNT_RESTRICTION: { severity: "critical", message: "Akun WhatsApp dibatasi oleh Meta; pengiriman bisa ditolak." },
    ACCOUNT_VIOLATION: { severity: "critical", message: "Meta mencatat pelanggaran kebijakan pada akun WhatsApp." },
    DISABLED_UPDATE: { severity: "critical", message: "Akun atau nomor WhatsApp dinonaktifkan oleh Meta." },
    ACCOUNT_DELETED: { severity: "critical", message: "Akun WhatsApp Business dihapus." },
    PARTNER_REMOVED: { severity: "warning", message: "Aplikasi ini dilepas dari akun WhatsApp Business." },
  },
  account_review_update: {
    REJECTED: { severity: "critical", message: "Peninjauan akun WhatsApp Business ditolak Meta." },
  },
  phone_number_quality_update: {
    DOWNGRADE: { severity: "warning", message: "Batas pengiriman nomor diturunkan Meta" },
    FLAGGED: { severity: "warning", message: "Kualitas nomor ditandai rendah oleh Meta; batas pengiriman bisa turun." },
  },
};

export async function listAccountEvents(fetcher: typeof fetch = fetch): Promise<readonly AccountEvent[]> {
  const body = await requestJson<{ events: readonly AccountEvent[] }>(
    "/api/v1/operations/account-events?limit=100",
    {},
    "Status akun WhatsApp gagal dimuat.",
    fetcher,
  );
  return body.events;
}

/**
 * Keeps the last 30 days' events that still need action, newest first, as Indonesian messages.
 * Only the latest event per WABA and webhook field counts, so a recovery (UNFLAGGED, APPROVED, …) clears its alert.
 */
export function accountAlerts(events: readonly AccountEvent[], now: Date = new Date()): readonly AccountAlert[] {
  return latestPerWabaAndField(events)
    .filter((event) => now.getTime() - Date.parse(event.occurredAt) <= ALERT_WINDOW_MS)
    .flatMap((event) => {
      const known = ALERTS[event.field]?.[event.event];
      if (!known) return [];
      const limit = currentLimit(event.details);
      const message = event.field === "phone_number_quality_update" && event.event === "DOWNGRADE"
        ? `${known.message}${limit ? ` menjadi ${limit}` : ""}.`
        : known.message;
      return [{ id: event.id, severity: known.severity, message, occurredAt: event.occurredAt }];
    })
    .sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt));
}

function latestPerWabaAndField(events: readonly AccountEvent[]): readonly AccountEvent[] {
  const latest = new Map<string, AccountEvent>();
  for (const event of events) {
    const key = `${event.wabaProviderAccountId}\u0000${event.field}`;
    const current = latest.get(key);
    if (!current || Date.parse(event.occurredAt) > Date.parse(current.occurredAt)) latest.set(key, event);
  }
  return [...latest.values()];
}

function currentLimit(details: unknown): string | undefined {
  if (typeof details !== "object" || details === null || !("current_limit" in details)) return undefined;
  return typeof details.current_limit === "string" ? details.current_limit : undefined;
}
