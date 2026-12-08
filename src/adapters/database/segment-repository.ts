import type { SegmentRepository } from "../../modules/contacts/domain/segment.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaSegmentRepository implements SegmentRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string) {
    const segments = await this.database.contactSegment.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: { id: true, organizationId: true, name: true, key: true, match: true, tags: { select: { tagId: true } }, groups: { select: { groupId: true } } },
    });
    return segments.map((segment) => ({ ...segment, tagIds: segment.tags.map((tag) => tag.tagId), groupIds: segment.groups.map((group) => group.groupId) }));
  }

  async create(input: Parameters<SegmentRepository["create"]>[0]) {
    return this.database.$transaction(async (transaction) => {
      const [tags, groups] = await Promise.all([
        input.tagIds.length === 0 ? [] : transaction.tag.findMany({ where: { organizationId: input.organizationId, id: { in: [...input.tagIds] } }, select: { id: true } }),
        input.groupIds.length === 0 ? [] : transaction.contactGroup.findMany({ where: { organizationId: input.organizationId, id: { in: [...input.groupIds] } }, select: { id: true } }),
      ]);
      if (tags.length !== input.tagIds.length) throw new Error("One or more tags were not found in the authorized organization.");
      if (groups.length !== input.groupIds.length) throw new Error("One or more groups were not found in the authorized organization.");
      const segment = await transaction.contactSegment.create({
        data: {
          organizationId: input.organizationId,
          name: input.name,
          key: input.key,
          match: input.match,
          tags: { create: input.tagIds.map((tagId) => ({ tagId })) },
          groups: { create: input.groupIds.map((groupId) => ({ groupId })) },
        },
        select: { id: true, organizationId: true, name: true, key: true, match: true, tags: { select: { tagId: true } }, groups: { select: { groupId: true } } },
      });
      return { ...segment, tagIds: segment.tags.map((tag) => tag.tagId), groupIds: segment.groups.map((group) => group.groupId) };
    });
  }

  async replace(input: Parameters<SegmentRepository["replace"]>[0]) {
    return this.database.$transaction(async (transaction) => {
      const [tags, groups, existing] = await Promise.all([
        input.tagIds.length === 0 ? [] : transaction.tag.findMany({ where: { organizationId: input.organizationId, id: { in: [...input.tagIds] } }, select: { id: true } }),
        input.groupIds.length === 0 ? [] : transaction.contactGroup.findMany({ where: { organizationId: input.organizationId, id: { in: [...input.groupIds] } }, select: { id: true } }),
        transaction.contactSegment.findFirst({ where: { id: input.id, organizationId: input.organizationId }, select: { id: true } }),
      ]);
      if (!existing) throw new Error("Segment was not found in the authorized organization.");
      if (tags.length !== input.tagIds.length) throw new Error("One or more tags were not found in the authorized organization.");
      if (groups.length !== input.groupIds.length) throw new Error("One or more groups were not found in the authorized organization.");
      const segment = await transaction.contactSegment.update({
        where: { id: input.id },
        data: {
          name: input.name,
          key: input.key,
          match: input.match,
          tags: { deleteMany: {}, create: input.tagIds.map((tagId) => ({ tagId })) },
          groups: { deleteMany: {}, create: input.groupIds.map((groupId) => ({ groupId })) },
        },
        select: { id: true, organizationId: true, name: true, key: true, match: true, tags: { select: { tagId: true } }, groups: { select: { groupId: true } } },
      });
      return { ...segment, tagIds: segment.tags.map((tag) => tag.tagId), groupIds: segment.groups.map((group) => group.groupId) };
    });
  }
}
