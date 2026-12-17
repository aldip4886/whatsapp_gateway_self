import type { CampaignDetailView } from "./campaign-form.js";
import { requestJson } from "./http.js";

export type CampaignAction = "edit" | "send" | "schedule" | "approve" | "pause" | "resume" | "cancel" | "report";

/** One campaign with what the signed-in user may do with it now. */
export type CampaignView = CampaignDetailView & { needsApproval: boolean; actions: CampaignAction[] };

export type CampaignReport = {
  campaignId: string;
  recipientCount: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  suppressed: number;
  cancelled: number;
  pending: number;
  replies: number;
  deliveryRate: number;
  readRate: number;
  replyRate: number;
  failureReasons: Array<{ reason: string; count: number }>;
};

export type DispatchResult = { queued: number; suppressed: number };

const campaignUrl = (id: string): string => `/api/v1/campaigns/${encodeURIComponent(id)}`;

export function listCampaigns(fetcher: typeof fetch = fetch): Promise<CampaignDetailView[]> {
  return requestJson("/api/v1/campaigns", {}, "Daftar campaign gagal dimuat.", fetcher);
}

export function getCampaignView(id: string, fetcher: typeof fetch = fetch): Promise<CampaignView> {
  return requestJson(campaignUrl(id), {}, "Campaign gagal dimuat.", fetcher);
}

export function sendCampaign(id: string, fetcher: typeof fetch = fetch): Promise<DispatchResult> {
  return requestJson(`${campaignUrl(id)}/dispatch`, { method: "POST" }, "Campaign gagal dikirim.", fetcher);
}

export function scheduleCampaign(id: string, scheduledAt: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  return requestJson(`${campaignUrl(id)}/schedule`, { method: "POST", body: JSON.stringify({ scheduledAt }) }, "Campaign gagal dijadwalkan.", fetcher);
}

export function controlCampaign(id: string, action: "pause" | "resume" | "cancel", fetcher: typeof fetch = fetch): Promise<{ state: string }> {
  return requestJson(`${campaignUrl(id)}/${action}`, { method: "POST" }, "Status campaign gagal diubah.", fetcher);
}

export function approveCampaign(id: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  return requestJson(`${campaignUrl(id)}/approve`, { method: "POST" }, "Campaign gagal disetujui.", fetcher);
}

export async function getCampaignReport(id: string, fetcher: typeof fetch = fetch): Promise<CampaignReport | null> {
  const { campaigns } = await requestJson<{ campaigns: CampaignReport[] }>(`/api/v1/analytics/campaigns?campaignId=${encodeURIComponent(id)}`, {}, "Laporan gagal dimuat.", fetcher);
  return campaigns[0] ?? null;
}

export function reportCsvUrl(id: string): string {
  return `/api/v1/analytics/campaigns/export.csv?campaignId=${encodeURIComponent(id)}`;
}
