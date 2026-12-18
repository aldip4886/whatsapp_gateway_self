-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "assigneeId" UUID,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "waitingSince" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Conversation_assigneeId_idx" ON "Conversation"("assigneeId");

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "TeamMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing conversations wait for a reply when the customer wrote after the team's last reply.
UPDATE "Conversation" AS conversation
SET "waitingSince" = conversation."lastInboundAt"
WHERE conversation."lastInboundAt" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "ConversationReply" AS reply
    WHERE reply."conversationId" = conversation."id" AND reply."createdAt" >= conversation."lastInboundAt"
  );
