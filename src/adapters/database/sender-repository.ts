import type { SenderRepository, SenderSummary } from "../../modules/whatsapp/domain/sender.js";
import type { SenderRecord, SenderRegistry } from "../../modules/whatsapp/application/sender-registration.js";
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

export class PrismaSenderRegistry implements SenderRegistry {
  constructor(private readonly database: DatabaseClient) {}

  async findSenderOrganization(phoneNumberId: string): Promise<string | null> {
    const sender = await this.database.sender.findUnique({
      where: { providerPhoneNumberId: phoneNumberId },
      select: { organization: { select: { name: true } } },
    });
    return sender?.organization.name ?? null;
  }

  save(record: SenderRecord): Promise<{ senderId: string; organizationId: string }> {
    return this.database.$transaction(async (transaction) => {
      const organization = await transaction.organization.upsert({
        where: { name: record.organizationName },
        create: { name: record.organizationName },
        update: {},
      });
      const waba = await transaction.whatsAppBusinessAccount.upsert({
        where: { organizationId_providerAccountId: { organizationId: organization.id, providerAccountId: record.businessAccountId } },
        create: { organizationId: organization.id, providerAccountId: record.businessAccountId },
        update: {},
      });
      const sender = await transaction.sender.upsert({
        where: { providerPhoneNumberId: record.phoneNumberId },
        create: { organizationId: organization.id, wabaId: waba.id, providerPhoneNumberId: record.phoneNumberId, displayName: record.displayName },
        update: { wabaId: waba.id, displayName: record.displayName, isActive: true },
      });
      return { senderId: sender.id, organizationId: organization.id };
    });
  }

  listOtherActiveSenders(organizationId: string, senderId: string): Promise<readonly { id: string; providerPhoneNumberId: string }[]> {
    return this.database.sender.findMany({
      where: { organizationId, isActive: true, id: { not: senderId } },
      select: { id: true, providerPhoneNumberId: true },
    });
  }
}
