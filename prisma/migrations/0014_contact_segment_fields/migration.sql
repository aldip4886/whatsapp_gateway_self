CREATE TYPE "SegmentField" AS ENUM ('name', 'phoneE164');
CREATE TYPE "SegmentFieldOperator" AS ENUM ('EQUALS', 'STARTS_WITH', 'CONTAINS');
CREATE TABLE "ContactSegmentField" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "segmentId" UUID NOT NULL,
  "field" "SegmentField" NOT NULL,
  "operator" "SegmentFieldOperator" NOT NULL,
  "value" TEXT NOT NULL,
  CONSTRAINT "ContactSegmentField_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactSegmentField_segmentId_field_operator_value_key" ON "ContactSegmentField"("segmentId", "field", "operator", "value");
ALTER TABLE "ContactSegmentField" ADD CONSTRAINT "ContactSegmentField_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "ContactSegment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
