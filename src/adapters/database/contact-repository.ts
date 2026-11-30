import type { ContactRepository } from "../../modules/contacts/domain/contact.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaContactRepository implements ContactRepository {
  constructor(private readonly database: DatabaseClient) {}

  async create(input: Parameters<ContactRepository["create"]>[0]) {
    const contact = await this.database.contact.create({
      data: {
        organizationId: input.organizationId,
        phoneE164: input.phoneE164,
      },
    });
    return {
      id: contact.id,
      organizationId: input.organizationId,
      phoneE164: contact.phoneE164,
      ...(input.name === undefined ? {} : { name: input.name }),
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }

  async findByPhone(organizationId: string, phoneE164: string) {
    const contact = await this.database.contact.findFirst({ where: { organizationId, phoneE164 } });
    if (!contact) return null;
    return {
      id: contact.id,
      organizationId: contact.organizationId,
      phoneE164: contact.phoneE164,
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }
}
