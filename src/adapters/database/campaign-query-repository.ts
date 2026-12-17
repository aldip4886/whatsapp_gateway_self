import type { CampaignMessage } from "../../modules/campaigns/domain/personalization.js";
import type {
  CampaignAudience,
  CampaignAudienceSource,
  CampaignDetail,
  CampaignQueryRepository,
  CampaignState,
} from "../../modules/campaigns/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

const LIST_LIMIT = 100;
const AUDIENCE_SOURCES: ReadonlySet<string> = new Set<CampaignAudienceSource>(["contacts", "tags", "groups", "segments", "lists"]);

const campaignSelect = {
  id: true,
  name: true,
  state: true,
  approved: true,
  scheduledAt: true,
  failureReason: true,
  updatedAt: true,
  senderId: true,
  approvalThreshold: true,
  message: true,
  audience: true,
  _count: { select: { recipients: true } },
} as const;

type CampaignRow = {
  id: string;
  name: string;
  state: CampaignState;
  approved: boolean;
  scheduledAt: Date | null;
  failureReason: string | null;
  updatedAt: Date;
  senderId: string;
  approvalThreshold: number;
  message: unknown;
  audience: unknown;
  _count: { recipients: number };
};

function audienceFromJson(value: unknown): CampaignAudience | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { source, ids } = value as Record<string, unknown>;
  if (typeof source !== "string" || !AUDIENCE_SOURCES.has(source)) return null;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return null;
  return { source: source as CampaignAudienceSource, ids };
}

function toDetail(row: CampaignRow): CampaignDetail {
  return {
    id: row.id,
    name: row.name,
    state: row.state,
    approved: row.approved,
    recipientCount: row._count.recipients,
    updatedAt: row.updatedAt,
    ...(row.scheduledAt ? { scheduledAt: row.scheduledAt } : {}),
    ...(row.failureReason ? { failureReason: row.failureReason } : {}),
    senderId: row.senderId,
    approvalThreshold: row.approvalThreshold,
    // Written only by campaign authoring after validation.
    message: row.message as CampaignMessage,
    audience: audienceFromJson(row.audience),
  };
}

export class PrismaCampaignQueryRepository implements CampaignQueryRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string, state?: CampaignState): Promise<readonly CampaignDetail[]> {
    const rows = await this.database.campaign.findMany({
      where: { organizationId, ...(state ? { state } : {}) },
      orderBy: { updatedAt: "desc" },
      take: LIST_LIMIT,
      select: campaignSelect,
    });
    return rows.map(toDetail);
  }

  async get(organizationId: string, campaignId: string): Promise<CampaignDetail | null> {
    const row = await this.database.campaign.findFirst({ where: { id: campaignId, organizationId }, select: campaignSelect });
    return row ? toDetail(row) : null;
  }
}
