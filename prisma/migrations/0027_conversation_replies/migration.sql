-- CreateEnum
CREATE TYPE "ReplyStatus" AS ENUM ('QUEUED', 'SENDING', 'UNKNOWN', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "inboundCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "readCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ConversationReply" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "message" JSONB NOT NULL,
    "text" TEXT,
    "status" "ReplyStatus" NOT NULL,
    "providerMessageId" TEXT,
    "failureCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversationReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConversationReply_providerMessageId_key" ON "ConversationReply"("providerMessageId");

-- CreateIndex
CREATE INDEX "ConversationReply_conversationId_createdAt_id_idx" ON "ConversationReply"("conversationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ConversationReply_status_updatedAt_idx" ON "ConversationReply"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "ConversationReply_createdAt_idx" ON "ConversationReply"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationReply_organizationId_key_key" ON "ConversationReply"("organizationId", "key");

-- AddForeignKey
ALTER TABLE "ConversationReply" ADD CONSTRAINT "ConversationReply_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

