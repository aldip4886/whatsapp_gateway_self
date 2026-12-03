ALTER TABLE "Campaign" ADD COLUMN "scheduledAt" TIMESTAMP(3);
CREATE INDEX "Campaign_state_scheduledAt_idx" ON "Campaign"("state", "scheduledAt");
