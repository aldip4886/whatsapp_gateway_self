-- Identifies the WhatsApp request behind a consent record, so redelivered webhooks record it once.
ALTER TABLE "Consent" ADD COLUMN "providerEventId" TEXT;
CREATE UNIQUE INDEX "Consent_providerEventId_key" ON "Consent"("providerEventId");
