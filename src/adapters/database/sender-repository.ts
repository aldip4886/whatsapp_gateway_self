import type { SenderRepository, SenderSummary } from "../../modules/whatsapp/domain/sender.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaSenderRepository implements SenderRepository {
  constructor(private readonly database: DatabaseClient) {}

  listActive(organizationId: string): Promise<readonly SenderSummary[]> {
    return this.database.sender.findMany({
      where: { organizationId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: { id: true, displayName: true, providerPhoneNumberId: true },
    });
  }
}
