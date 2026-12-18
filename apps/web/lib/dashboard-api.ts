import { requestJson } from "./http.js";

export type CampaignMetrics = {
  campaignId: string;
  campaignName: string;
  recipientCount: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  suppressed: number;
  cancelled: number;
  pending: number;
  failureReasons: ReadonlyArray<{ reason: string; count: number }>;
  replies: number;
  /** Percentages from 0 to 100. */
  deliveryRate: number;
  readRate: number;
  replyRate: number;
};

export type QueueSummary = {
  name: string;
  counts: { waiting: number; active: number; delayed: number; failed: number; completed: number };
};

export type CampaignTotals = {
  campaigns: number;
  recipients: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  suppressed: number;
  replies: number;
  /** Percentages from 0 to 100, one decimal, computed over every campaign together. */
  deliveryRate: number;
  readRate: number;
  failureReasons: ReadonlyArray<{ reason: string; count: number }>;
};

const MAX_REASONS = 5;

export const REPORT_DAYS = 90;

/** Campaigns of the last `REPORT_DAYS` days; the API needs a period. */
export async function listCampaignMetrics(fetcher: typeof fetch = fetch, now: Date = new Date()): Promise<readonly CampaignMetrics[]> {
  const from = new Date(now.getTime() - REPORT_DAYS * 24 * 60 * 60 * 1_000);
  const query = new URLSearchParams({ from: from.toISOString(), to: now.toISOString() });
  return (await requestJson<{ campaigns: readonly CampaignMetrics[] }>(`/api/v1/analytics/campaigns?${query.toString()}`, {}, "Laporan campaign gagal dimuat.", fetcher)).campaigns;
}

export async function listQueues(fetcher: typeof fetch = fetch): Promise<readonly QueueSummary[]> {
  return (await requestJson<{ queues: readonly QueueSummary[] }>("/api/v1/operations/queues", {}, "Status antrean gagal dimuat.", fetcher)).queues;
}

function percent(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 1_000) / 10;
}

export function campaignTotals(metrics: readonly CampaignMetrics[]): CampaignTotals {
  const sum = (pick: (metric: CampaignMetrics) => number) => metrics.reduce((total, metric) => total + pick(metric), 0);
  const sent = sum(({ sent }) => sent);
  const delivered = sum(({ delivered }) => delivered);
  const read = sum(({ read }) => read);
  const reasons = new Map<string, number>();
  for (const { reason, count } of metrics.flatMap(({ failureReasons }) => failureReasons)) reasons.set(reason, (reasons.get(reason) ?? 0) + count);
  return {
    campaigns: metrics.length,
    recipients: sum(({ recipientCount }) => recipientCount),
    sent,
    delivered,
    read,
    failed: sum(({ failed }) => failed),
    suppressed: sum(({ suppressed }) => suppressed),
    replies: sum(({ replies }) => replies),
    deliveryRate: percent(delivered, sent),
    readRate: percent(read, delivered),
    failureReasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((left, right) => right.count - left.count).slice(0, MAX_REASONS),
  };
}

/** One line for operators: whether messages are moving. */
export function queueHealth(queues: readonly QueueSummary[]): { waiting: number; failed: number; text: string; tone: "green" | "gold" | "red" } {
  const waiting = queues.reduce((total, { counts }) => total + counts.waiting + counts.delayed + counts.active, 0);
  const failed = queues.reduce((total, { counts }) => total + counts.failed, 0);
  if (failed > 0) return { waiting, failed, text: `${failed} pekerjaan gagal perlu diperiksa`, tone: "red" };
  if (waiting > 0) return { waiting, failed, text: `${waiting} pesan sedang diproses`, tone: "gold" };
  return { waiting, failed, text: "Semua antrean lancar", tone: "green" };
}

export function formatNumber(value: number): string {
  return value.toLocaleString("id-ID");
}
