import { requestJson } from "./http.js";

export type TemplateStatus = "APPROVED" | "PENDING" | "REJECTED" | "PAUSED";
export type TemplateCategory = "AUTHENTICATION" | "MARKETING" | "UTILITY";

export type CatalogTemplate = {
  id: string;
  providerTemplateId: string;
  name: string;
  language: string;
  category: TemplateCategory;
  status: TemplateStatus;
  variables: readonly string[];
  body?: string;
};

export type SkippedTemplate = { providerTemplateId: string; language: string; reason: string };

export type TemplateSyncSummary = {
  created: number;
  updated: number;
  unchanged: number;
  deactivated: number;
  skipped: readonly SkippedTemplate[];
};

export function listTemplates(fetcher: typeof fetch = fetch): Promise<readonly CatalogTemplate[]> {
  return requestJson("/api/v1/templates", {}, "Katalog template gagal dimuat.", fetcher);
}

export function syncTemplates(fetcher: typeof fetch = fetch): Promise<TemplateSyncSummary> {
  return requestJson("/api/v1/templates/sync", { method: "POST" }, "Sinkronisasi template gagal.", fetcher);
}
