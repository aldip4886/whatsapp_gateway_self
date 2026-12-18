import { DelayedError, Worker } from "bullmq";
import { MetaCloudApi, MetaCloudApiError } from "../adapters/whatsapp/meta-cloud-api.js";
import { createDatabaseClient } from "../adapters/database/prisma-client.js";
import { PrismaConsentPolicy } from "../adapters/database/consent-policy.js";
import { campaignDispatchDependencies, redisConnection } from "../api/bootstrap.js";
import { classifyProviderError } from "../modules/messaging/application/error-classification.js";
import type { DispatchJob } from "../modules/messaging/domain/types.js";
import { createWhatsAppSendProcessor, type MessageOutcome } from "./whatsapp-send-processor.js";
import { BullMqDispatchQueue, CAMPAIGN_DISPATCH_QUEUE } from "../adapters/queue/bullmq-dispatch-queue.js";
import { loadConfig } from "../platform/config.js";
import { PrismaWebhookEventStore } from "../adapters/database/webhook-event-store.js";
import { createWebhookProcessingWorker } from "./webhook-processing-worker.js";
import { createWebhookStatusProcessor } from "./webhook-status-processor.js";
import { completeCampaignIfSettled } from "./campaign-completion.js";
import { startPolling } from "./polling.js";
import { ConversationRecorder } from "./conversation-recorder.js";
import { ReplySender, recoverReplies } from "./reply-sender.js";
import { PrismaConversationReplyRepository } from "../adapters/database/conversation-reply-repository.js";
import { BullMqReplyQueue, CONVERSATION_REPLY_QUEUE, type ReplyJob } from "../adapters/queue/bullmq-reply-queue.js";
import { ReplyPolicy } from "../modules/conversations/application/reply-policy.js";
import { PrismaConversationRepository } from "../adapters/database/conversation-repository.js";
import { PrismaAuditWriter } from "../adapters/database/audit-writer.js";
import { PrismaCampaignStateStore } from "../adapters/database/campaign-state-store.js";
import { PrismaTemplateRepository } from "../adapters/database/template-repository.js";
import { CampaignService } from "../modules/campaigns/application/campaign-service.js";
import { ScheduledCampaignRunner } from "../modules/campaigns/application/scheduled-campaigns.js";
import { TemplateCatalog } from "../modules/templates/application/template-catalog.js";

const SCHEDULE_POLL_INTERVAL_MS = 15_000;
const REPLY_RECOVERY_INTERVAL_MS = 30_000;
const RETENTION_INTERVAL_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;

const config = loadConfig(process.env);
const accessToken = config.whatsappAccessToken;
const senderId = config.whatsappSenderId;
const phoneNumberId = config.whatsappPhoneNumberId;
if (!accessToken || !senderId || !phoneNumberId) {
  throw new Error("Worker requires WHATSAPP_ACCESS_TOKEN, WHATSAPP_SENDER_ID, and WHATSAPP_PHONE_NUMBER_ID.");
}

function positiveInteger(name: string, fallback: number): number {
  const value = process.env[name] === undefined ? fallback : Number(process.env[name]);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`);
  return value;
}

const workerConcurrency = positiveInteger("WHATSAPP_WORKER_CONCURRENCY", 5);
const rateLimitMax = positiveInteger("WHATSAPP_RATE_LIMIT_MAX", 10);
const rateLimitDurationMs = positiveInteger("WHATSAPP_RATE_LIMIT_DURATION_MS", 1_000);

const database = createDatabaseClient();
const provider = new MetaCloudApi({ accessToken, apiVersion: config.whatsappApiVersion });
const consent = new PrismaConsentPolicy(database);
const outcomes = {
  async claim(job: DispatchJob) {
    try {
      await database.messageSendOutcome.create({
        data: {
          idempotencyKey: job.idempotencyKey,
          campaignId: job.campaignId,
          organizationId: job.organizationId,
          recipientSnapshotId: job.recipientSnapshotId,
          recipientId: job.recipientId,
          status: "SENDING",
        },
      });
      return true;
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error;
      const retried = await database.messageSendOutcome.updateMany({
        where: { idempotencyKey: job.idempotencyKey, status: "RETRYABLE" },
        data: { status: "SENDING", failureClass: null, errorReason: null },
      });
      return retried.count === 1;
    }
  },
  async record(outcome: MessageOutcome, job: DispatchJob) {
    await database.messageSendOutcome.updateMany({
      where: {
        idempotencyKey: outcome.idempotencyKey,
        status: { in: ["SENDING", "RETRYABLE", "UNKNOWN"] },
      },
      data: {
        status: outcome.status,
        ...(outcome.providerMessageId ? { providerMessageId: outcome.providerMessageId } : {}),
        ...(outcome.failureClass ? { failureClass: outcome.failureClass } : {}),
        ...(outcome.errorReason ? { errorReason: outcome.errorReason } : {}),
      },
    });
  },
};

const send = createWhatsAppSendProcessor(provider, outcomes);
let worker: Worker<DispatchJob>;
worker = new Worker<DispatchJob>(CAMPAIGN_DISPATCH_QUEUE, async (job, token) => {
  const data = job.data;
  if (data.senderId !== senderId) throw Object.assign(new Error("Dispatch sender does not match the configured WhatsApp sender."), { failureClass: "VALIDATION" });

  const campaign = await database.campaign.findUnique({ where: { id: data.campaignId }, select: { state: true } });
  if (!campaign) throw new Error(`Campaign ${data.campaignId} was not found.`);
  // SCHEDULED: paused while its recipients were being queued, then resumed.
  if (campaign.state === "PAUSED" || campaign.state === "QUEUED" || campaign.state === "SCHEDULED") {
    await job.moveToDelayed(Date.now() + 5_000, token);
    throw new DelayedError();
  }

  const isStopped = campaign.state === "CANCELLED" || campaign.state === "FAILED";
  // Checked before the claim: a claimed recipient is not attempted again.
  if (!isStopped && campaign.state !== "RUNNING") throw new Error(`Campaign is not running (current state: ${campaign.state}).`);

  if (!(await outcomes.claim(data))) {
    await completeCampaignIfSettled(database, data.campaignId);
    return;
  }

  if (isStopped) {
    const errorReason = campaign.state === "FAILED" ? "Campaign failed to start before this recipient was sent." : "Campaign was cancelled before this recipient was sent.";
    await outcomes.record({ idempotencyKey: data.idempotencyKey, status: "CANCELLED", errorReason }, data);
    return;
  }

  const decision = await consent.check({
    organizationId: data.organizationId,
    senderId: data.senderId,
    recipientId: data.recipientId,
  });
  if (!decision.eligible) {
    const failureClass = "POLICY_CONSENT" as const;
    await outcomes.record({ idempotencyKey: data.idempotencyKey, status: "FAILED", failureClass, errorReason: `Recipient is not eligible: ${decision.reason}.` }, data);
    await completeCampaignIfSettled(database, data.campaignId);
    return;
  }

  try {
    await send({ ...data, senderId: phoneNumberId }, { isLastAttempt: job.attemptsMade + 1 >= (job.opts.attempts ?? 1) });
  } catch (error) {
    if (error instanceof MetaCloudApiError && error.status === 429 && error.retryAfterMs !== undefined) {
      await worker.rateLimit(Math.max(1, error.retryAfterMs));
      throw Worker.RateLimitError();
    }
    throw error;
  }
  await completeCampaignIfSettled(database, data.campaignId);
}, {
  connection: redisConnection(config.redisUrl),
  concurrency: workerConcurrency,
  limiter: {
    max: rateLimitMax,
    duration: rateLimitDurationMs,
  },
});
const webhookEvents = new PrismaWebhookEventStore(database);
const conversations = new PrismaConversationRepository(database);
const replies = new PrismaConversationReplyRepository(database);
const webhookWorker = createWebhookProcessingWorker(
  redisConnection(config.redisUrl),
  webhookEvents,
  createWebhookStatusProcessor(provider, database, new ConversationRecorder(conversations), replies),
);

const audit = new PrismaAuditWriter(database);
const dispatchQueue = new BullMqDispatchQueue(redisConnection(config.redisUrl));
const scheduledCampaigns = new ScheduledCampaignRunner({
  store: new PrismaCampaignStateStore(database),
  campaigns: new CampaignService(campaignDispatchDependencies(
    database,
    dispatchQueue,
    audit,
    new TemplateCatalog(new PrismaTemplateRepository(database), audit),
  )),
  audit,
  onError: (campaignId, error) => {
    console.error(JSON.stringify({ event: "scheduled_campaign_start_interrupted", campaignId, message: error instanceof Error ? error.message : String(error) }));
  },
});
const schedulePolling = startPolling(() => scheduledCampaigns.runDue(), SCHEDULE_POLL_INTERVAL_MS, (error) => {
  console.error(JSON.stringify({ event: "campaign_schedule_poll_failed", message: error instanceof Error ? error.message : String(error) }));
});

const templates = new TemplateCatalog(new PrismaTemplateRepository(database), audit);
const replySender = new ReplySender({ store: replies, policy: new ReplyPolicy({ consent, templates }), provider });
const replyWorker = new Worker<ReplyJob>(
  CONVERSATION_REPLY_QUEUE,
  (job) => replySender.send(job.data.replyId, job.attemptsMade + 1 >= (job.opts.attempts ?? 1)),
  { connection: redisConnection(config.redisUrl), concurrency: workerConcurrency, limiter: { max: rateLimitMax, duration: rateLimitDurationMs } },
);
const replyQueue = new BullMqReplyQueue(redisConnection(config.redisUrl));
const replyRecovery = startPolling(() => recoverReplies({ store: replies, queue: replyQueue }), REPLY_RECOVERY_INTERVAL_MS, (error) => {
  console.error(JSON.stringify({ event: "conversation_reply_recovery_failed", errorType: error instanceof Error ? error.name : "unknown" }));
});

const retention = startPolling(async () => {
  const purged = await conversations.purgeBefore(new Date(Date.now() - config.messageRetentionDays * DAY_MS));
  if (Object.values(purged).some((count) => count > 0)) console.info(JSON.stringify({ event: "message_retention_applied", ...purged }));
}, RETENTION_INTERVAL_MS, (error) => {
  console.error(JSON.stringify({ event: "message_retention_failed", message: error instanceof Error ? error.message : String(error) }));
});

worker.on("failed", (job, error) => {
  console.error(JSON.stringify({ event: "whatsapp_send_job_failed", jobId: job?.id, attemptsMade: job?.attemptsMade, failureClass: classifyProviderError(error), message: error.message }));
});
worker.on("error", (error) => {
  console.error(JSON.stringify({ event: "whatsapp_worker_error", message: error.message }));
});
webhookWorker.on("failed", (job, error) => {
  console.error(JSON.stringify({ event: "webhook_processing_job_failed", jobId: job?.id, attemptsMade: job?.attemptsMade, message: error.message }));
});
webhookWorker.on("error", (error) => {
  console.error(JSON.stringify({ event: "webhook_worker_error", message: error.message }));
});

replyWorker.on("failed", (job, error) => {
  console.error(JSON.stringify({ event: "conversation_reply_job_failed", jobId: job?.id, attemptsMade: job?.attemptsMade, errorType: error.name }));
});
replyWorker.on("error", (error) => {
  console.error(JSON.stringify({ event: "conversation_reply_worker_error", message: error.message }));
});

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  await Promise.all([worker.close(), webhookWorker.close(), schedulePolling.close(), retention.close(), replyWorker.close(), replyRecovery.close()]);
  await Promise.all([dispatchQueue.close(), replyQueue.close()]);
  await database.$disconnect();
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
