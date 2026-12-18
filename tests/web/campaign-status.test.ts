import { describe, expect, it, vi } from "vitest";
import { approveCampaign, controlCampaign, getCampaignReport, listCampaigns, reportCsvUrl, scheduleCampaign, sendCampaign } from "../../apps/web/lib/campaign-control-api.js";
import { isInProgress, localInputValue, scheduleFromInput, stateLabel, timeZoneLabel, stateTone } from "../../apps/web/lib/campaign-status.js";

const ok = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("campaign control API client", () => {
  it("calls the route of each action", async () => {
    const fetcher = ok({});
    await listCampaigns(fetcher);
    await sendCampaign("c 1", fetcher);
    await scheduleCampaign("c1", "2026-12-20T02:00:00.000Z", fetcher);
    await controlCampaign("c1", "pause", fetcher);
    await approveCampaign("c1", fetcher);

    expect(fetcher.mock.calls.map(([url, init]: unknown[]) => [url, (init as RequestInit).method ?? "GET", (init as RequestInit).body])).toEqual([
      ["/api/v1/campaigns", "GET", undefined],
      ["/api/v1/campaigns/c%201/dispatch", "POST", undefined],
      ["/api/v1/campaigns/c1/schedule", "POST", JSON.stringify({ scheduledAt: "2026-12-20T02:00:00.000Z" })],
      ["/api/v1/campaigns/c1/pause", "POST", undefined],
      ["/api/v1/campaigns/c1/approve", "POST", undefined],
    ]);
  });

  it("reads one campaign's report and links its CSV", async () => {
    const fetcher = ok({ campaigns: [{ campaignId: "c1", sent: 2 }] });
    await expect(getCampaignReport("c1", fetcher)).resolves.toMatchObject({ sent: 2 });
    expect(fetcher).toHaveBeenCalledWith("/api/v1/analytics/campaigns?campaignId=c1", expect.anything());
    await expect(getCampaignReport("c1", ok({ campaigns: [] }))).resolves.toBeNull();
    expect(reportCsvUrl("c 1")).toBe("/api/v1/analytics/campaigns/export.csv?campaignId=c%201");
  });
});

describe("campaign status helpers", () => {
  const now = new Date("2026-12-17T03:00:00.000Z");

  it("labels every state in Indonesian", () => {
    expect(["DRAFT", "SCHEDULED", "QUEUED", "RUNNING", "PAUSED", "CANCELLED", "COMPLETED", "FAILED"].map(stateLabel)).toEqual(["Draft", "Terjadwal", "Menyiapkan antrean", "Sedang dikirim", "Dijeda", "Dibatalkan", "Selesai", "Gagal dimulai"]);
    expect(stateLabel("NEW")).toBe("NEW");
    expect([isInProgress("QUEUED"), isInProgress("RUNNING"), isInProgress("COMPLETED")]).toEqual([true, true, false]);
  });

  it("turns the local time field into a UTC time and back", () => {
    const input = localInputValue(new Date("2026-12-20T02:00:00.000Z"));
    expect(scheduleFromInput(input, now)).toEqual({ ok: true, payload: "2026-12-20T02:00:00.000Z" });
  });

  it("rejects a missing or past time", () => {
    expect(scheduleFromInput("", now)).toEqual({ ok: false, error: "Isi tanggal dan jam pengiriman." });
    expect(scheduleFromInput(localInputValue(now), now)).toEqual({ ok: false, error: "Waktu pengiriman harus di masa depan." });
  });

  it("names the time zone", () => {
    expect(timeZoneLabel("Asia/Jakarta", now)).toBe("WIB (Asia/Jakarta)");
  });
});

describe("campaign state tone", () => {
  it("colours finished, running, waiting and stopped campaigns apart", () => {
    expect(["COMPLETED", "RUNNING", "QUEUED", "SCHEDULED", "PAUSED", "DRAFT", "FAILED", "CANCELLED", "OTHER"].map(stateTone))
      .toEqual(["green", "blue", "blue", "gold", "gold", "", "red", "red", ""]);
  });
});
