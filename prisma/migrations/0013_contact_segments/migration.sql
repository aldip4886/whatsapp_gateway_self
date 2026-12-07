CREATE TYPE "SegmentMatch" AS ENUM ('ANY', 'ALL');
CREATE TABLE "ContactSegment" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "match" "SegmentMatch" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ContactSegment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactSegment_organizationId_key_key" ON "ContactSegment"("organizationId", "key");
CREATE INDEX "ContactSegment_organizationId_name_idx" ON "ContactSegment"("organizationId", "name");
ALTER TABLE "ContactSegment" ADD CONSTRAINT "ContactSegment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "ContactSegmentTag" (
  "segmentId" UUID NOT NULL,
  "tagId" UUID NOT NULL,
  CONSTRAINT "ContactSegmentTag_pkey" PRIMARY KEY ("segmentId", "tagId")
);
CREATE INDEX "ContactSegmentTag_tagId_segmentId_idx" ON "ContactSegmentTag"("tagId", "segmentId");
ALTER TABLE "ContactSegmentTag" ADD CONSTRAINT "ContactSegmentTag_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "ContactSegment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactSegmentTag" ADD CONSTRAINT "ContactSegmentTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "ContactSegmentGroup" (
  "segmentId" UUID NOT NULL,
  "groupId" UUID NOT NULL,
  CONSTRAINT "ContactSegmentGroup_pkey" PRIMARY KEY ("segmentId", "groupId")
);
CREATE INDEX "ContactSegmentGroup_groupId_segmentId_idx" ON "ContactSegmentGroup"("groupId", "segmentId");
ALTER TABLE "ContactSegmentGroup" ADD CONSTRAINT "ContactSegmentGroup_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "ContactSegment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactSegmentGroup" ADD CONSTRAINT "ContactSegmentGroup_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ContactGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
