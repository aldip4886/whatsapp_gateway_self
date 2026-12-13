import type { CampaignDetailView, CampaignDraftPayload } from "./campaign-form.js";
import { requestJson } from "./http.js";

export type DraftSaveResult = { id: string; name: string; state: string; recipientCount: number };
export type TemplatePreview = { rendered: string; missingVariables: string[] };

export function listDraftCampaigns(fetcher: typeof fetch = fetch): Promise<CampaignDetailView[]> {
  return requestJson("/api/v1/campaigns?state=DRAFT", {}, "Daftar draft campaign gagal dimuat.", fetcher);
}

export function getCampaign(id: string, fetcher: typeof fetch = fetch): Promise<CampaignDetailView> {
  return requestJson(`/api/v1/campaigns/${encodeURIComponent(id)}`, {}, "Campaign gagal dimuat.", fetcher);
}

/** Creates a draft when `id` is undefined, otherwise replaces the existing draft. */
export function saveDraft(id: string | undefined, payload: CampaignDraftPayload, fetcher: typeof fetch = fetch): Promise<DraftSaveResult> {
  return id === undefined
    ? requestJson("/api/v1/campaigns", { method: "POST", body: JSON.stringify(payload) }, "Draft campaign gagal dibuat.", fetcher)
    : requestJson(`/api/v1/campaigns/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) }, "Draft campaign gagal disimpan.", fetcher);
}

export function previewTemplate(input: { templateId: string; language: string; variables: Record<string, string> }, fetcher: typeof fetch = fetch): Promise<TemplatePreview> {
  return requestJson("/api/v1/campaigns/preview", { method: "POST", body: JSON.stringify(input) }, "Preview gagal dibuat.", fetcher);
}
