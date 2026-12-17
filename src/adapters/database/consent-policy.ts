import type { ConsentPolicy, ConsentDecision } from "../../modules/contacts/domain/types.js";
import type { DatabaseClient } from "./prisma-client.js";

/** The same rule as `PrismaConsentPolicy.check`, for many contacts at once. Contacts without consent are absent. */
export async function latestConsentByContact(
  database: Pick<DatabaseClient, "consent">,
  input: { organizationId: string; senderId: string; contactIds: readonly string[] },
): Promise<ReadonlyMap<string, "OPTED_IN" | "OPTED_OUT">> {
  const consents = await database.consent.findMany({
    where: { organizationId: input.organizationId, senderId: input.senderId, contactId: { in: [...input.contactIds] } },
    orderBy: [{ recordedAt: "asc" }, { id: "asc" }],
    select: { contactId: true, status: true },
  });
  // Later entries replace earlier ones.
  return new Map(consents.map(({ contactId, status }) => [contactId, status]));
}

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
