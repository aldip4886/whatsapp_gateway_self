import type { AccountEventRepository, AccountEventSummary } from "../../modules/whatsapp/domain/account-event.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaAccountEventRepository implements AccountEventRepository {
  constructor(private readonly database: DatabaseClient) {}

  async listRecent(organizationId: string, limit: number): Promise<readonly AccountEventSummary[]> {
    const rows = await this.database.whatsAppAccountEvent.findMany({
      where: { organizationId },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
      take: limit,
      select: { id: true, field: true, event: true, details: true, occurredAt: true, waba: { select: { providerAccountId: true } } },
    });
    return rows.map(({ waba, ...row }) => ({ ...row, wabaProviderAccountId: waba.providerAccountId }));
  }
}
