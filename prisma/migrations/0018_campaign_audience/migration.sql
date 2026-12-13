-- Null for campaigns created before the audience selection was stored.
ALTER TABLE "Campaign" ADD COLUMN "audience" JSONB;
