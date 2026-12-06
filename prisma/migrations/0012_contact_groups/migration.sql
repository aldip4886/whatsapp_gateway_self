CREATE TABLE "ContactGroup" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ContactGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContactGroup_organizationId_key_key" ON "ContactGroup"("organizationId", "key");
CREATE INDEX "ContactGroup_organizationId_name_idx" ON "ContactGroup"("organizationId", "name");
ALTER TABLE "ContactGroup" ADD CONSTRAINT "ContactGroup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "ContactGroupMember" (
  "contactId" UUID NOT NULL,
  "groupId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ContactGroupMember_pkey" PRIMARY KEY ("contactId", "groupId")
);
CREATE INDEX "ContactGroupMember_groupId_contactId_idx" ON "ContactGroupMember"("groupId", "contactId");
ALTER TABLE "ContactGroupMember" ADD CONSTRAINT "ContactGroupMember_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactGroupMember" ADD CONSTRAINT "ContactGroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ContactGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
