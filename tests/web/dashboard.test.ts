import { describe, expect, it, vi } from "vitest";
import { campaignTotals, listCampaignMetrics, listQueues, queueHealth, type CampaignMetrics, type QueueSummary } from "../../apps/web/lib/dashboard-api.js";

const metric = (overrides: Partial<CampaignMetrics>): CampaignMetrics => ({
  campaignId: "c", campaignName: "C", recipientCount: 0, sent: 0, delivered: 0, read: 0, failed: 0, suppressed: 0, cancelled: 0, pending: 0,
  failureReasons: [], replies: 0, deliveryRate: 0, readRate: 0, replyRate: 0, ...overrides,
});
const queue = (counts: Partial<QueueSummary["counts"]>): QueueSummary => ({ name: "q", counts: { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, ...counts } });

describe("dashboard", () => {
  it("adds campaigns up and computes rates over all of them", () => {
    const totals = campaignTotals([
      metric({ recipientCount: 10, sent: 10, delivered: 9, read: 3, failed: 1, replies: 2, failureReasons: [{ reason: "A", count: 1 }] }),
      metric({ recipientCount: 5, sent: 2, delivered: 1, read: 1, suppressed: 3, failureReasons: [{ reason: "B", count: 4 }, { reason: "A", count: 2 }] }),
    ]);
    expect(totals).toEqual({
      campaigns: 2, recipients: 15, sent: 12, delivered: 10, read: 4, failed: 1, suppressed: 3, replies: 2, deliveryRate: 83.3, readRate: 40,
      failureReasons: [{ reason: "B", count: 4 }, { reason: "A", count: 3 }],
    });
    expect(campaignTotals([])).toMatchObject({ campaigns: 0, deliveryRate: 0, readRate: 0 });
  });

  it("says whether messages are moving", () => {
    expect(queueHealth([queue({ completed: 9 })])).toMatchObject({ tone: "green", text: "Semua antrean lancar" });
    expect(queueHealth([queue({ waiting: 2 }), queue({ delayed: 1 })])).toMatchObject({ tone: "gold", waiting: 3 });
    expect(queueHealth([queue({ waiting: 2, failed: 1 })])).toMatchObject({ tone: "red", failed: 1 });
  });

  it("reads the analytics and queue endpoints", async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => new Response(JSON.stringify(String(url).includes("queues") ? { queues: [] } : { campaigns: [] })));
    await expect(listCampaignMetrics(fetcher, new Date("2026-12-19T00:00:00.000Z"))).resolves.toEqual([]);
    await expect(listQueues(fetcher)).resolves.toEqual([]);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/v1/analytics/campaigns?from=2026-09-20T00%3A00%3A00.000Z&to=2026-12-19T00%3A00%3A00.000Z", "/api/v1/operations/queues"]);
  });
});
