export type SegmentMatch = "ANY" | "ALL";

export const SEGMENT_FIELDS = ["name", "phoneE164"] as const;
export type SegmentField = (typeof SEGMENT_FIELDS)[number];

export const SEGMENT_FIELD_OPERATORS = ["EQUALS", "STARTS_WITH", "CONTAINS"] as const;
export type SegmentFieldOperator = (typeof SEGMENT_FIELD_OPERATORS)[number];

export type SegmentFieldRule = {
  field: SegmentField;
  operator: SegmentFieldOperator;
  value: string;
};

export type SavedSegment = {
  id: string;
  organizationId: string;
  name: string;
  key: string;
  match: SegmentMatch;
  tagIds: readonly string[];
  groupIds: readonly string[];
  fieldRules: readonly SegmentFieldRule[];
};

export type CreateSegmentInput = Omit<SavedSegment, "id">;

export interface SegmentRepository {
  create(input: CreateSegmentInput): Promise<SavedSegment>;
  replace(input: SavedSegment): Promise<SavedSegment>;
  list(organizationId: string): Promise<readonly SavedSegment[]>;
}
