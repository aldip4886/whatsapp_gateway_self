"use client";

import { useEffect, useState } from "react";
import { accountAlerts, listAccountEvents, type AccountAlert } from "../lib/account-events-api";

const COLORS: Record<AccountAlert["severity"], { background: string; border: string }> = {
  critical: { background: "#fdecea", border: "#b3261e" },
  warning: { background: "#fff4e5", border: "#b26a00" },
};

/** Meta account restrictions and quality drops from the last 30 days; hidden when there are none or the user cannot see them. */
export function AccountAlerts() {
  const [alerts, setAlerts] = useState<readonly AccountAlert[]>([]);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    listAccountEvents()
      .then((events) => { if (active) setAlerts(accountAlerts(events)); })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : "";
        // Users without operations:read, or a signed-out session, simply see no banner.
        if (!active || message.startsWith("Permission denied") || message.startsWith("Authentication")) return;
        setLoadError(message || "Status akun WhatsApp gagal dimuat.");
      });
    return () => { active = false; };
  }, []);

  if (loadError) {
    return <p role="status" style={{ maxWidth: 960, margin: "16px auto 0", fontFamily: "system-ui", color: "#5f6368" }}>Status akun WhatsApp tidak dapat diperiksa: {loadError}</p>;
  }
  if (alerts.length === 0) return null;
  return (
    <section role="alert" aria-label="Status akun WhatsApp" style={{ maxWidth: 960, margin: "16px auto 0", fontFamily: "system-ui", display: "grid", gap: 8 }}>
      {alerts.map((alert) => (
        <p key={alert.id} style={{ margin: 0, padding: "8px 12px", background: COLORS[alert.severity].background, borderLeft: `4px solid ${COLORS[alert.severity].border}` }}>
          <strong>{alert.message}</strong>{" "}
          <time dateTime={alert.occurredAt}>{new Date(alert.occurredAt).toLocaleString("id-ID")}</time>
        </p>
      ))}
    </section>
  );
}
