import type { SavedSegment, SegmentFieldRule, SegmentRepository } from "../../modules/contacts/domain/segment.js";
import type { DatabaseClient } from "./prisma-client.js";

const segmentSelect = {
  id: true,
  organizationId: true,
  name: true,
  key: true,
  match: true,
  tags: { select: { tagId: true } },
  groups: { select: { groupId: true } },
  fields: { select: { field: true, operator: true, value: true } },
} as const;

type SegmentRow = Omit<SavedSegment, "tagIds" | "groupIds" | "fieldRules"> & {
  tags: readonly { tagId: string }[];
  groups: readonly { groupId: string }[];
  fields: readonly SegmentFieldRule[];
};

function toSavedSegment({ tags, groups, fields, ...segment }: SegmentRow): SavedSegment {
  return {
    ...segment,
    tagIds: tags.map((tag) => tag.tagId),
    groupIds: groups.map((group) => group.groupId),
    fieldRules: fields.map(({ field, operator, value }) => ({ field, operator, value })),
  };
}

function toFieldRow(rule: SegmentFieldRule): SegmentFieldRule {
  return { field: rule.field, operator: rule.operator, value: rule.value };
}

export class PrismaSegmentRepository implements SegmentRepository {
  constructor(private readonly database: DatabaseClient) {}

  async list(organizationId: string) {
    const segments = await this.database.contactSegment.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: segmentSelect,
    });
    return segments.map(toSavedSegment);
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
          fields: { create: input.fieldRules.map(toFieldRow) },
        },
        select: segmentSelect,
      });
      return toSavedSegment(segment);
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
          fields: { deleteMany: {}, create: input.fieldRules.map(toFieldRow) },
        },
        select: segmentSelect,
      });
      return toSavedSegment(segment);
    });
  }
}
