import type { TemplateStatus, TemplateSyncSummary } from "./template-catalog-api.js";

const STATUS_LABELS: Readonly<Record<TemplateStatus, string>> = {
  APPROVED: "Disetujui",
  PENDING: "Menunggu review",
  REJECTED: "Ditolak",
  PAUSED: "Dijeda",
};

export function templateStatusLabel(status: TemplateStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function describeSyncSummary(summary: TemplateSyncSummary): string {
  return `Sinkronisasi selesai: ${summary.created} baru, ${summary.updated} diperbarui, ${summary.unchanged} tidak berubah, ${summary.deactivated} dinonaktifkan, ${summary.skipped.length} dilewati.`;
}
