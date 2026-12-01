CREATE TABLE "public"."Organization" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."WhatsAppBusinessAccount" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "providerAccountId" TEXT NOT NULL,
  "displayName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppBusinessAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."Sender" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "wabaId" UUID NOT NULL,
  "providerPhoneNumberId" TEXT NOT NULL,
  "displayName" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Sender_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "public"."AdminSession" (
  "id" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "wabaId" UUID NOT NULL,
  "senderId" UUID NOT NULL,
  "roles" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Organization_name_key" ON "public"."Organization"("name");
CREATE UNIQUE INDEX "WhatsAppBusinessAccount_organizationId_providerAccountId_key" ON "public"."WhatsAppBusinessAccount"("organizationId", "providerAccountId");
CREATE UNIQUE INDEX "Sender_providerPhoneNumberId_key" ON "public"."Sender"("providerPhoneNumberId");
CREATE INDEX "Sender_organizationId_isActive_idx" ON "public"."Sender"("organizationId", "isActive");
CREATE UNIQUE INDEX "AdminSession_tokenHash_key" ON "public"."AdminSession"("tokenHash");
CREATE INDEX "AdminSession_organizationId_expiresAt_idx" ON "public"."AdminSession"("organizationId", "expiresAt");

ALTER TABLE "public"."WhatsAppBusinessAccount" ADD CONSTRAINT "WhatsAppBusinessAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."Sender" ADD CONSTRAINT "Sender_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."Sender" ADD CONSTRAINT "Sender_wabaId_fkey" FOREIGN KEY ("wabaId") REFERENCES "public"."WhatsAppBusinessAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."AdminSession" ADD CONSTRAINT "AdminSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "public"."Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."AdminSession" ADD CONSTRAINT "AdminSession_wabaId_fkey" FOREIGN KEY ("wabaId") REFERENCES "public"."WhatsAppBusinessAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."AdminSession" ADD CONSTRAINT "AdminSession_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "public"."Sender"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
