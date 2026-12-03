import { normalizePhoneE164, type ContactRepository } from "../../modules/contacts/domain/contact.js";
import type { Prisma } from "@prisma/client";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaContactRepository implements ContactRepository {
  constructor(private readonly database: DatabaseClient) {}

  async create(input: Parameters<ContactRepository["create"]>[0]) {
    const data = {
        organizationId: input.organizationId,
        phoneE164: input.phoneE164,
        ...(input.name === undefined ? {} : { name: input.name }),
    };
    const contact = await this.database.contact.upsert({
      where: { organizationId_phoneE164: { organizationId: input.organizationId, phoneE164: input.phoneE164 } },
      create: data,
      update: { deletedAt: null, ...(input.name === undefined ? {} : { name: input.name }) },
    });
    return {
      id: contact.id,
      organizationId: contact.organizationId,
      phoneE164: contact.phoneE164,
      ...(contact.name === null ? {} : { name: contact.name }),
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }

  async findByPhone(organizationId: string, phoneE164: string) {
    const contact = await this.database.contact.findFirst({ where: { organizationId, phoneE164, deletedAt: null } });
    if (!contact) return null;
    return {
      id: contact.id,
      organizationId: contact.organizationId,
      phoneE164: contact.phoneE164,
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }

  async list(query: Parameters<ContactRepository["list"]>[0]) {
    const where: Prisma.ContactWhereInput = {
      organizationId: query.organizationId,
      deletedAt: null,
    };
    if (query.query !== undefined) {
      const search = contactSearch(query.query);
      where.OR = search === undefined
        ? [{ name: { contains: query.query, mode: "insensitive" } }]
        : [{ phoneE164: search }, { name: { contains: query.query, mode: "insensitive" } }];
    }
    const [contacts, total] = await Promise.all([
      this.database.contact.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.limit, take: query.limit }),
      this.database.contact.count({ where }),
    ]);
    return {
      contacts: contacts.map((contact) => ({
        id: contact.id,
        organizationId: contact.organizationId,
        phoneE164: contact.phoneE164,
        ...(contact.name === null ? {} : { name: contact.name }),
        createdAt: contact.createdAt,
        updatedAt: contact.updatedAt,
      })),
      total,
    };
  }

  async remove(organizationId: string, contactId: string): Promise<void> {
    await this.database.contact.updateMany({ where: { id: contactId, organizationId, deletedAt: null }, data: { deletedAt: new Date() } });
  }
}

function contactSearch(query: string | undefined): string | undefined {
  if (query === undefined) return undefined;
  try {
    return normalizePhoneE164(query);
  } catch {
    return undefined;
  }
}
