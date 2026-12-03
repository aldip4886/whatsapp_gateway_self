import type { ConsentPolicy, ConsentDecision } from "../../modules/contacts/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaConsentPolicy implements ConsentPolicy {
  constructor(private readonly database: DatabaseClient) {}

  async check(input: { organizationId: string; senderId: string; recipientId: string }): Promise<ConsentDecision> {
    const latest = await this.database.consent.findFirst({
      where: {
        contactId: input.recipientId,
        organizationId: input.organizationId,
        senderId: input.senderId,
      },
      orderBy: [{ recordedAt: "desc" }, { id: "desc" }],
    });

    if (!latest || latest.status === "OPTED_OUT") return { eligible: false, reason: latest ? "SUPPRESSED" : "NO_CONSENT" };
    return { eligible: true };
  }
}
