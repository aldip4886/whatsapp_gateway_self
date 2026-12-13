import type { DatabaseClient } from "./prisma-client.js";
import type { ContactGroup, GroupRepository } from "../../modules/contacts/domain/group.js";

export class PrismaGroupRepository implements GroupRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string): Promise<readonly ContactGroup[]> {
    return this.database.contactGroup.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: { id: true, organizationId: true, name: true, key: true },
    });
  }

  async addMember(input: Parameters<GroupRepository["addMember"]>[0]): Promise<ContactGroup> {
    return this.database.$transaction(async (transaction) => {
      const contact = await transaction.contact.findFirst({ where: { id: input.contactId, organizationId: input.organizationId, deletedAt: null }, select: { id: true } });
      if (!contact) throw new Error("Contact was not found in the authorized organization.");
      const group = await transaction.contactGroup.upsert({
        where: { organizationId_key: { organizationId: input.organizationId, key: input.key } },
        create: { organizationId: input.organizationId, name: input.name, key: input.key },
        update: { name: input.name },
      });
      await transaction.contactGroupMember.upsert({ where: { contactId_groupId: { contactId: contact.id, groupId: group.id } }, create: { contactId: contact.id, groupId: group.id }, update: {} });
      return { id: group.id, organizationId: group.organizationId, name: group.name, key: group.key };
    });
  }
}
