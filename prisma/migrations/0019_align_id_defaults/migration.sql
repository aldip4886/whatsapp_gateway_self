-- Earlier migrations gave these IDs a database default that the Prisma schema
-- does not declare. Prisma generates every ID itself (@default(uuid())), so the
-- defaults are dropped to keep the database identical to the schema.
ALTER TABLE "ContactGroup" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "ContactImportRow" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "ContactSegment" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "ContactSegmentField" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "MessageTemplate" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "Tag" ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "TemplateChange" ALTER COLUMN "id" DROP DEFAULT;
