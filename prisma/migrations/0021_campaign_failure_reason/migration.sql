-- Why an automatic start failed; null unless the campaign is FAILED.
ALTER TABLE "Campaign" ADD COLUMN "failureReason" TEXT;
