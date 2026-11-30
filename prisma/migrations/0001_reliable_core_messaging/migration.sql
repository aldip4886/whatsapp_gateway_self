CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "public"."CampaignState" AS ENUM ('DRAFT', 'SCHEDULED', 'QUEUED', 'RUNNING', 'PAUSED', 'CANCELLED', 'COMPLETED', 'FAILED');
CREATE TYPE "public"."ConsentStatus" AS ENUM ('OPTED_IN', 'OPTED_OUT');

CREATE TABLE "public"."Campaign" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "senderId" UUID NOT NULL,
  "state" "public"."CampaignState" NOT NULL DEFAULT 'DRAFT',
  "approved" BOOLEAN NOT NULL DEFAULT false,
  "approvalThreshold" INTEGER NOT NULL DEFAULT 1000,
  "message" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."CampaignRecipient" (
  "id" UUID NOT NULL,
  "campaignId" UUID NOT NULL,
  "recipientId" UUID NOT NULL,
  "phoneE164" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CampaignRecipient_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."Contact" (
  "id" UUID NOT NULL,
  "phoneE164" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."Consent" (
  "id" UUID NOT NULL,
  "contactId" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "senderId" UUID NOT NULL,
  "status" "public"."ConsentStatus" NOT NULL,
  "source" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Consent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."AuditLog" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "type" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."WebhookEvent" (
  "id" UUID NOT NULL,
  "provider" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Campaign_organizationId_state_idx" ON "public"."Campaign"("organizationId", "state");
CREATE INDEX "CampaignRecipient_campaignId_idx" ON "public"."CampaignRecipient"("campaignId");
CREATE UNIQUE INDEX "CampaignRecipient_campaignId_id_key" ON "public"."CampaignRecipient"("campaignId", "id");
CREATE UNIQUE INDEX "Contact_phoneE164_key" ON "public"."Contact"("phoneE164");
CREATE INDEX "Consent_contactId_organizationId_senderId_recordedAt_idx" ON "public"."Consent"("contactId", "organizationId", "senderId", "recordedAt");
CREATE INDEX "AuditLog_organizationId_createdAt_idx" ON "public"."AuditLog"("organizationId", "createdAt");
CREATE UNIQUE INDEX "WebhookEvent_providerEventId_key" ON "public"."WebhookEvent"("providerEventId");
CREATE INDEX "WebhookEvent_provider_receivedAt_idx" ON "public"."WebhookEvent"("provider", "receivedAt");

ALTER TABLE "public"."CampaignRecipient" ADD CONSTRAINT "CampaignRecipient_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "public"."Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."Consent" ADD CONSTRAINT "Consent_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "public"."Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
