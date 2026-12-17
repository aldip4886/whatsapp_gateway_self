import type { RecipientSnapshotRepository } from "../../modules/campaigns/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaRecipientSnapshotRepository implements RecipientSnapshotRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(campaignId: string) {
    const recipients = await this.database.campaignRecipient.findMany({
      where: { campaignId },
      orderBy: { createdAt: "asc" },
    });

    return recipients.map((recipient) => ({
      recipientSnapshotId: recipient.id,
      recipientId: recipient.recipientId,
      phoneE164: recipient.phoneE164,
      // Written only by the draft repository.
      ...(recipient.variables ? { variables: recipient.variables as Record<string, string> } : {}),
    }));
  }
}
