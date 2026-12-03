CREATE TYPE "TemplateCategory" AS ENUM ('AUTHENTICATION', 'MARKETING', 'UTILITY');
CREATE TYPE "TemplateStatus" AS ENUM ('APPROVED', 'PENDING', 'REJECTED', 'PAUSED');

CREATE TABLE "MessageTemplate" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "providerTemplateId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" "TemplateCategory" NOT NULL,
  "language" TEXT NOT NULL,
  "status" "TemplateStatus" NOT NULL,
  "variables" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MessageTemplate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MessageTemplate_organizationId_providerTemplateId_key" ON "MessageTemplate"("organizationId", "providerTemplateId");
CREATE INDEX "MessageTemplate_organizationId_status_idx" ON "MessageTemplate"("organizationId", "status");
ALTER TABLE "MessageTemplate" ADD CONSTRAINT "MessageTemplate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "TemplateChange" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "templateId" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "status" "TemplateStatus" NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TemplateChange_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TemplateChange_templateId_version_key" ON "TemplateChange"("templateId", "version");
CREATE INDEX "TemplateChange_templateId_createdAt_idx" ON "TemplateChange"("templateId", "createdAt");
ALTER TABLE "TemplateChange" ADD CONSTRAINT "TemplateChange_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "MessageTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
