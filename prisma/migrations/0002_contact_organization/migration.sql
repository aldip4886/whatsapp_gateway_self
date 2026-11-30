ALTER TABLE "public"."Contact" ADD COLUMN "organizationId" UUID;

UPDATE "public"."Contact"
SET "organizationId" = '00000000-0000-0000-0000-000000000001'
WHERE "organizationId" IS NULL;

ALTER TABLE "public"."Contact" ALTER COLUMN "organizationId" SET NOT NULL;
DROP INDEX "public"."Contact_phoneE164_key";
CREATE UNIQUE INDEX "Contact_organizationId_phoneE164_key" ON "public"."Contact"("organizationId", "phoneE164");
