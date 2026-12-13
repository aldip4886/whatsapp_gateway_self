import { apiErrorMessage } from "./api-error.js";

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

export async function listTemplates(fetcher: typeof fetch = fetch): Promise<readonly CatalogTemplate[]> {
  const response = await fetcher("/api/v1/templates", { credentials: "include" });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Katalog template gagal dimuat."));
  return (await response.json()) as readonly CatalogTemplate[];
}

export async function syncTemplates(fetcher: typeof fetch = fetch): Promise<TemplateSyncSummary> {
  const response = await fetcher("/api/v1/templates/sync", { method: "POST", credentials: "include" });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Sinkronisasi template gagal."));
  return (await response.json()) as TemplateSyncSummary;
}
