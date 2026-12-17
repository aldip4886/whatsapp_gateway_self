CREATE TABLE "ParticipantList" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "columns" TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ParticipantList_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ParticipantList_organizationId_createdAt_idx" ON "ParticipantList"("organizationId", "createdAt");
CREATE TABLE "ParticipantListEntry" (
  "participantListId" UUID NOT NULL,
  "contactId" UUID NOT NULL,
  "name" TEXT,
  "values" JSONB NOT NULL,
  CONSTRAINT "ParticipantListEntry_pkey" PRIMARY KEY ("participantListId", "contactId")
);
CREATE INDEX "ParticipantListEntry_contactId_idx" ON "ParticipantListEntry"("contactId");
ALTER TABLE "ParticipantListEntry" ADD CONSTRAINT "ParticipantListEntry_participantListId_fkey" FOREIGN KEY ("participantListId") REFERENCES "ParticipantList"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ParticipantListEntry" ADD CONSTRAINT "ParticipantListEntry_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
