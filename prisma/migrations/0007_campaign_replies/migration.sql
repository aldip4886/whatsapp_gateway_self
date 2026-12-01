CREATE TABLE "public"."CampaignReply" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "campaignId" UUID NOT NULL,
  "recipientSnapshotId" UUID NOT NULL,
  "outboundProviderMessageId" TEXT NOT NULL,
  "providerReplyId" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CampaignReply_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CampaignReply_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "public"."Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CampaignReply_providerReplyId_key" ON "public"."CampaignReply"("providerReplyId");
CREATE INDEX "CampaignReply_organizationId_campaignId_occurredAt_idx" ON "public"."CampaignReply"("organizationId", "campaignId", "occurredAt");
CREATE INDEX "CampaignReply_outboundProviderMessageId_idx" ON "public"."CampaignReply"("outboundProviderMessageId");
