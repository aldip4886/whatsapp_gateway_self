-- Template values resolved from the contact when the recipient was snapshotted.
ALTER TABLE "CampaignRecipient" ADD COLUMN "variables" JSONB;
