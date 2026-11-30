CREATE TYPE "public"."MessageSendStatus" AS ENUM ('SENDING', 'UNKNOWN', 'RETRYABLE', 'CANCELLED', 'SENT', 'DELIVERED', 'READ', 'FAILED');

CREATE TABLE "public"."MessageSendOutcome" (
  "id" UUID NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "campaignId" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "recipientSnapshotId" UUID NOT NULL,
  "recipientId" UUID NOT NULL,
  "status" "public"."MessageSendStatus" NOT NULL,
  "providerMessageId" TEXT,
  "providerStatusAt" TIMESTAMP(3),
  "failureClass" TEXT,
  "errorReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MessageSendOutcome_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MessageSendOutcome_idempotencyKey_key" ON "public"."MessageSendOutcome"("idempotencyKey");
CREATE INDEX "MessageSendOutcome_campaignId_status_idx" ON "public"."MessageSendOutcome"("campaignId", "status");
CREATE INDEX "MessageSendOutcome_organizationId_createdAt_idx" ON "public"."MessageSendOutcome"("organizationId", "createdAt");
