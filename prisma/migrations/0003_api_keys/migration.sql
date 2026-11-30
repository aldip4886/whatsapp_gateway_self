CREATE TABLE "public"."ApiKey" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "hash" TEXT NOT NULL,
  "roles" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ApiKey_hash_key" ON "public"."ApiKey"("hash");
CREATE INDEX "ApiKey_organizationId_revokedAt_idx" ON "public"."ApiKey"("organizationId", "revokedAt");
