"use client";

import { useEffect, useState } from "react";
import { accountAlerts, listAccountEvents, type AccountAlert } from "../lib/account-events-api";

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
    return <p role="status" className="banner">Status akun WhatsApp tidak dapat diperiksa: {loadError}</p>;
  }
  if (alerts.length === 0) return null;
  return (
    <section role="alert" aria-label="Status akun WhatsApp" style={{ display: "grid", gap: 8 }}>
      {alerts.map((alert) => (
        <p key={alert.id} className={`banner ${alert.severity === "critical" ? "critical" : ""}`} style={{ color: "var(--ink)" }}>
          <strong>{alert.message}</strong>{" "}
          <time dateTime={alert.occurredAt}>{new Date(alert.occurredAt).toLocaleString("id-ID")}</time>
        </p>
      ))}
    </section>
  );
}
