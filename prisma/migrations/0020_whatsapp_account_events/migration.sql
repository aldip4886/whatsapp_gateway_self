CREATE TABLE "WhatsAppAccountEvent" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "wabaId" UUID NOT NULL,
  "webhookEventId" UUID NOT NULL,
  "sequence" INTEGER NOT NULL,
  "field" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "details" JSONB NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppAccountEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppAccountEvent_webhookEventId_wabaId_sequence_key" ON "WhatsAppAccountEvent"("webhookEventId", "wabaId", "sequence");
CREATE INDEX "WhatsAppAccountEvent_organizationId_occurredAt_idx" ON "WhatsAppAccountEvent"("organizationId", "occurredAt");
ALTER TABLE "WhatsAppAccountEvent" ADD CONSTRAINT "WhatsAppAccountEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WhatsAppAccountEvent" ADD CONSTRAINT "WhatsAppAccountEvent_wabaId_fkey" FOREIGN KEY ("wabaId") REFERENCES "WhatsAppBusinessAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WhatsAppAccountEvent" ADD CONSTRAINT "WhatsAppAccountEvent_webhookEventId_fkey" FOREIGN KEY ("webhookEventId") REFERENCES "WebhookEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
