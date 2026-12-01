import type { ConsentRepository } from "../../modules/contacts/application/consent-service.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaConsentRepository implements ConsentRepository {
  constructor(private readonly database: DatabaseClient) {}

  async record(input: Parameters<ConsentRepository["record"]>[0]) {
    const contact = await this.database.contact.findFirst({
      where: { id: input.contactId, organizationId: input.organizationId },
      select: { id: true },
    });
    if (!contact) throw new Error("Contact was not found in the authorized organization.");
    const record = await this.database.consent.create({
      data: {
        contactId: input.contactId,
        organizationId: input.organizationId,
        senderId: input.senderId,
        status: input.status,
        source: input.source,
        scope: input.scope,
      },
      select: { id: true, recordedAt: true },
    });
    return record;
  }
}
