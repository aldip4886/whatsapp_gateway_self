import { describe, expect, it, vi } from "vitest";
import { accountAlerts, listAccountEvents, type AccountEvent } from "../../apps/web/lib/account-events-api.js";

const now = new Date("2026-12-16T12:00:00.000Z");
const event = (overrides: Partial<AccountEvent>): AccountEvent => ({
  id: "event-1",
  wabaProviderAccountId: "meta-waba-1",
  field: "account_update",
  event: "ACCOUNT_RESTRICTION",
  details: {},
  occurredAt: "2026-12-16T09:00:00.000Z",
  ...overrides,
});

describe("account events API client", () => {
  it("lists recent account events with same-origin credentials", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ events: [event({})] }), { status: 200 }));

    await expect(listAccountEvents(fetcher)).resolves.toEqual([event({})]);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/operations/account-events?limit=100", expect.objectContaining({ credentials: "include" }));
  });

  it("surfaces the API error message", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ error: "Permission denied: operations:read" }), { status: 403 }));

    await expect(listAccountEvents(fetcher)).rejects.toThrow("Permission denied: operations:read");
  });
});

describe("accountAlerts", () => {
  it("turns restrictive and degrading events into readable alerts, newest first", () => {
    const alerts = accountAlerts([
      event({ id: "a", event: "ACCOUNT_RESTRICTION", occurredAt: "2026-12-16T09:00:00.000Z" }),
      event({ id: "b", field: "phone_number_quality_update", event: "DOWNGRADE", details: { current_limit: "TIER_1K" }, occurredAt: "2026-12-16T10:00:00.000Z" }),
      event({ id: "c", field: "account_review_update", event: "REJECTED", occurredAt: "2026-12-15T10:00:00.000Z" }),
    ], now);

    expect(alerts.map((alert) => [alert.id, alert.severity])).toEqual([["b", "warning"], ["a", "critical"], ["c", "critical"]]);
    expect(alerts[0]!.message).toContain("TIER_1K");
    expect(alerts[1]!.message).toMatch(/dibatasi/i);
  });

  it("drops an alert once a later event for the same WABA and field supersedes it", () => {
    expect(accountAlerts([
      event({ id: "flagged", field: "phone_number_quality_update", event: "FLAGGED", occurredAt: "2026-12-14T09:00:00.000Z" }),
      event({ id: "unflagged", field: "phone_number_quality_update", event: "UNFLAGGED", occurredAt: "2026-12-15T09:00:00.000Z" }),
      event({ id: "rejected", field: "account_review_update", event: "REJECTED", occurredAt: "2026-12-13T09:00:00.000Z" }),
      event({ id: "other-waba", wabaProviderAccountId: "meta-waba-2", field: "account_review_update", event: "APPROVED", occurredAt: "2026-12-15T09:00:00.000Z" }),
    ], now).map((alert) => alert.id)).toEqual(["rejected"]);
  });

  it("leaves out informational events, events older than 30 days, and unknown event names", () => {
    expect(accountAlerts([
      event({ id: "ok", event: "VERIFIED_ACCOUNT" }),
      event({ id: "upgrade", field: "phone_number_quality_update", event: "UPGRADE" }),
      event({ id: "old", occurredAt: "2026-11-01T00:00:00.000Z" }),
      event({ id: "unknown", event: "SOMETHING_NEW" }),
    ], now)).toEqual([]);
  });
});
