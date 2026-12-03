CREATE TYPE "ContactImportStatus" AS ENUM ('PENDING', 'COMMITTED');

ALTER TABLE "Contact" ADD COLUMN "name" TEXT;
ALTER TABLE "Contact" ADD COLUMN "deletedAt" TIMESTAMP(3);
CREATE INDEX "Contact_organizationId_deletedAt_createdAt_idx" ON "Contact"("organizationId", "deletedAt", "createdAt");

CREATE TABLE "ContactImport" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "status" "ContactImportStatus" NOT NULL,
  "totalRows" INTEGER NOT NULL,
  "validRows" INTEGER NOT NULL,
  "duplicateRows" INTEGER NOT NULL,
  "errorRows" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContactImport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ContactImport_organizationId_createdAt_idx" ON "ContactImport"("organizationId", "createdAt");
CREATE TABLE "ContactImportRow" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "contactImportId" UUID NOT NULL,
  "rowNumber" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "phoneE164" TEXT,
  "name" TEXT,
  "duplicateOf" TEXT,
  "errors" JSONB,
  CONSTRAINT "ContactImportRow_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactImportRow_contactImportId_rowNumber_key" ON "ContactImportRow"("contactImportId", "rowNumber");
ALTER TABLE "ContactImportRow" ADD CONSTRAINT "ContactImportRow_contactImportId_fkey" FOREIGN KEY ("contactImportId") REFERENCES "ContactImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
