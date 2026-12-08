import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import type { CreateSegmentInput, SavedSegment, SegmentRepository } from "../domain/segment.js";

type CreateSegmentRequest = Omit<CreateSegmentInput, "organizationId" | "key" | "tagIds" | "groupIds"> & {
  tagIds?: readonly string[];
  groupIds?: readonly string[];
};

export class SegmentService {
  constructor(private readonly repository: SegmentRepository, private readonly audit?: AuditWriter) {}

  async list(context: AuthorizationContext): Promise<readonly SavedSegment[]> {
    requirePermission(context, "contact:read");
    return this.repository.list(context.organizationId);
  }

  async create(context: AuthorizationContext, input: CreateSegmentRequest): Promise<SavedSegment> {
    requirePermission(context, "contact:write");
    const segmentInput = validateSegmentInput(context.organizationId, input);
    const segment = await this.repository.create(segmentInput);
    await this.audit?.record({ organizationId: context.organizationId, type: "contact.segment.created", payload: { segmentId: segment.id, key: segment.key, match: segment.match } });
    return segment;
  }

  async update(context: AuthorizationContext, id: string, input: CreateSegmentRequest): Promise<SavedSegment> {
    requirePermission(context, "contact:write");
    const segment = await this.repository.replace({ id, ...validateSegmentInput(context.organizationId, input) });
    await this.audit?.record({ organizationId: context.organizationId, type: "contact.segment.updated", payload: { segmentId: segment.id, key: segment.key, match: segment.match } });
    return segment;
  }
}

function validateSegmentInput(organizationId: string, input: CreateSegmentRequest): CreateSegmentInput {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 80) throw new Error("Segment name must contain between 1 and 80 characters.");
  if (input.match !== "ANY" && input.match !== "ALL") throw new Error("Segment match must be ANY or ALL.");
  const tagIds = input.tagIds ?? [];
  const groupIds = input.groupIds ?? [];
  if (tagIds.length + groupIds.length === 0) throw new Error("Segment must select at least one tag or group.");
  if (tagIds.length > 100 || groupIds.length > 100) throw new Error("Segment can select at most 100 tags and 100 groups.");
  if (new Set(tagIds).size !== tagIds.length || new Set(groupIds).size !== groupIds.length) throw new Error("Segment rules cannot contain duplicate IDs.");
  if ([...tagIds, ...groupIds].some((id) => !isUuid(id))) throw new Error("Segment tag and group IDs must be UUIDs.");
  return { organizationId, name, key: name.toLocaleLowerCase("id-ID"), match: input.match, tagIds, groupIds };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}
