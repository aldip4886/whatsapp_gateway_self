import type { DatabaseClient } from "./prisma-client.js";
import type { ContactTag, TagRepository } from "../../modules/contacts/domain/tag.js";

export class PrismaTagRepository implements TagRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string): Promise<readonly ContactTag[]> {
    return this.database.tag.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: { id: true, organizationId: true, name: true, key: true },
    });
  }

  async assign(input: Parameters<TagRepository["assign"]>[0]): Promise<ContactTag> {
    return this.database.$transaction(async (transaction) => {
      const contact = await transaction.contact.findFirst({
        where: { id: input.contactId, organizationId: input.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!contact) throw new Error("Contact was not found in the authorized organization.");
      const tag = await transaction.tag.upsert({
        where: { organizationId_key: { organizationId: input.organizationId, key: input.key } },
        create: { organizationId: input.organizationId, name: input.name, key: input.key },
        update: { name: input.name },
      });
      await transaction.contactTag.upsert({
        where: { contactId_tagId: { contactId: contact.id, tagId: tag.id } },
        create: { contactId: contact.id, tagId: tag.id },
        update: {},
      });
      return { id: tag.id, organizationId: tag.organizationId, name: tag.name, key: tag.key };
    });
  }
}
