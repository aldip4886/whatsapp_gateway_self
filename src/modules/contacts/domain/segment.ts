export type SegmentMatch = "ANY" | "ALL";

export type SavedSegment = {
  id: string;
  organizationId: string;
  name: string;
  key: string;
  match: SegmentMatch;
  tagIds: readonly string[];
  groupIds: readonly string[];
};

export type CreateSegmentInput = Omit<SavedSegment, "id">;

export interface SegmentRepository {
  create(input: CreateSegmentInput): Promise<SavedSegment>;
  replace(input: SavedSegment): Promise<SavedSegment>;
  list(organizationId: string): Promise<readonly SavedSegment[]>;
}
