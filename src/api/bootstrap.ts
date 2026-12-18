import type { Server } from "node:http";
import type { ConnectionOptions } from "bullmq";
import { createDatabaseClient, type DatabaseClient } from "../adapters/database/prisma-client.js";
import { PrismaApiKeyStore } from "../platform/auth/api-key-repository.js";
import { ApiKeyAuthenticator } from "../platform/auth/api-key.js";
import { RequestAuthenticatorChain } from "../platform/auth/request-authenticator.js";
import { PrismaSessionStore } from "../platform/auth/session-repository.js";
import { SessionAuthenticator } from "../platform/auth/session.js";
import type { AuditWriter } from "../platform/audit.js";
import { InMemoryRateLimiter } from "../platform/rate-limit.js";
import { PrismaCampaignRepository } from "../adapters/database/campaign-repository.js";
import { PrismaRecipientSnapshotRepository } from "../adapters/database/recipient-snapshot-repository.js";
import { PrismaConsentPolicy } from "../adapters/database/consent-policy.js";
import { PrismaAuditWriter } from "../adapters/database/audit-writer.js";
import { BullMqDispatchQueue } from "../adapters/queue/bullmq-dispatch-queue.js";
import { PrismaContactRepository } from "../adapters/database/contact-repository.js";
import { CampaignService, type CampaignServiceDependencies } from "../modules/campaigns/application/campaign-service.js";
import { ContactService } from "../modules/contacts/application/contact-service.js";
import { createApiServer } from "./server.js";
import { HealthChecks } from "../platform/health.js";
import { PrismaWebhookEventStore } from "../adapters/database/webhook-event-store.js";
import { BullMqWebhookQueue } from "../adapters/queue/bullmq-webhook-queue.js";
import { WebhookIntake } from "../modules/webhooks/application/webhook-intake.js";
import { WhatsAppWebhookHttpHandler } from "../modules/webhooks/application/http-webhook.js";
import { PrismaCampaignStateStore } from "../adapters/database/campaign-state-store.js";
import { PrismaCampaignDraftRepository } from "../adapters/database/campaign-draft-repository.js";
import { PrismaCampaignAnalyticsRepository } from "../adapters/database/campaign-analytics-repository.js";
import { CampaignAnalyticsService } from "../modules/analytics/application/campaign-analytics.js";
import { QueueOperations } from "../platform/queue-operations.js";
import { PrismaConsentRepository } from "../adapters/database/consent-repository.js";
import { ConsentService } from "../modules/contacts/application/consent-service.js";
import { PrismaContactImportRepository } from "../adapters/database/contact-import-repository.js";
import { ContactImportService } from "../modules/contacts/application/contact-import-service.js";
import { PrismaParticipantListRepository } from "../adapters/database/participant-list-repository.js";
import { ParticipantListService } from "../modules/contacts/application/participant-list-service.js";
import { TagService } from "../modules/contacts/application/tag-service.js";
import { PrismaTagRepository } from "../adapters/database/tag-repository.js";
import { GroupService } from "../modules/contacts/application/group-service.js";
import { PrismaGroupRepository } from "../adapters/database/group-repository.js";
import { SegmentService } from "../modules/contacts/application/segment-service.js";
import { PrismaSegmentRepository } from "../adapters/database/segment-repository.js";
import { PrismaTemplateRepository } from "../adapters/database/template-repository.js";
import { TemplateCatalog, type TemplateDispatchValidator } from "../modules/templates/application/template-catalog.js";
import { TemplateSynchronizer } from "../modules/templates/application/template-sync.js";
import { SenderDirectory } from "../modules/whatsapp/application/sender-directory.js";
import { AccountEventLog } from "../modules/whatsapp/application/account-event-log.js";
import { PrismaAccountEventRepository } from "../adapters/database/account-event-repository.js";
import { ConversationService } from "../modules/conversations/application/conversation-service.js";
import { ConversationContextService } from "../modules/conversations/application/conversation-context-service.js";
import { PrismaConversationContextRepository } from "../adapters/database/conversation-context-repository.js";
import { PrismaConversationReplyRepository } from "../adapters/database/conversation-reply-repository.js";
import { BullMqReplyQueue } from "../adapters/queue/bullmq-reply-queue.js";
import { ReplyPolicy } from "../modules/conversations/application/reply-policy.js";
import { ReplyService } from "../modules/conversations/application/reply-service.js";
import { AssignmentService } from "../modules/conversations/application/assignment-service.js";
import { PrismaConversationAssignmentRepository } from "../adapters/database/conversation-assignment-repository.js";
import { PrismaConversationRepository } from "../adapters/database/conversation-repository.js";
import { GoogleIdentityProvider, type GoogleSignInConfig } from "../adapters/google/google-identity.js";
import { PrismaSignInStore } from "../adapters/database/sign-in-store.js";
import { PrismaTeamRepository } from "../adapters/database/team-repository.js";
import { SignInService } from "../modules/team/application/sign-in-service.js";
import { TeamService } from "../modules/team/application/team-service.js";
import type { SignInRoutes } from "./v1/auth-routes.js";
import { PrismaSenderRepository } from "../adapters/database/sender-repository.js";
import { CampaignQueryService } from "../modules/campaigns/application/campaign-queries.js";
import { PrismaCampaignQueryRepository } from "../adapters/database/campaign-query-repository.js";
import { MetaTemplateSource } from "../adapters/whatsapp/meta-template-source.js";

export type Application = { server: Server; close(): Promise<void> };

export function redisConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

/** Campaign start wiring shared by the API (send now) and the worker (scheduled start). */
export function campaignDispatchDependencies(
  database: DatabaseClient,
  queue: BullMqDispatchQueue,
  audit: AuditWriter,
  templates: TemplateDispatchValidator,
): Pick<CampaignServiceDependencies, "preflight" | "dispatch" | "controls"> {
  const consent = new PrismaConsentPolicy(database);
  return {
    preflight: {
      campaigns: new PrismaCampaignRepository(database),
      recipients: new PrismaRecipientSnapshotRepository(database),
      consent,
      templates,
    },
    dispatch: {
      eligibility: { isSuppressed: async (input) => (await consent.check(input)).eligible === false },
      queue: {
        enqueue: async (job) => { await queue.enqueue(job); },
        isQueued: (idempotencyKey) => queue.isQueued(idempotencyKey),
      },
      audit: { record: async (event) => audit.record({ organizationId: event.organizationId, type: event.type, payload: event }) },
    },
    controls: { store: new PrismaCampaignStateStore(database), audit },
  };
}

const SIGN_IN_WINDOW_MS = 60_000;
/** One sign-in takes two requests. The total also holds when a caller pretends to be many clients. */
const SIGN_IN_REQUESTS_PER_CLIENT = 20;
const SIGN_IN_REQUESTS_IN_TOTAL = 120;

function googleSignInRoutes(database: DatabaseClient, config: GoogleSignInConfig, preferredSenderId: string | undefined): SignInRoutes {
  const total = new InMemoryRateLimiter(SIGN_IN_REQUESTS_IN_TOTAL, SIGN_IN_WINDOW_MS);
  const perClient = new InMemoryRateLimiter(SIGN_IN_REQUESTS_PER_CLIENT, SIGN_IN_WINDOW_MS);
  return {
    service: new SignInService({
      provider: new GoogleIdentityProvider(config),
      store: new PrismaSignInStore(database),
      ...(preferredSenderId ? { preferredSenderId } : {}),
    }),
    secureCookies: config.redirectUrl.startsWith("https:"),
    limiter: { allow: async (client) => await perClient.allow(client) && await total.allow("all") },
  };
}

export function createApplication(options: { databaseUrl?: string; redisUrl: string; webhookVerifyToken: string; webhookAppSecret: string; campaignApprovalThreshold?: number; activeSenderId?: string; templateProvider?: { accessToken: string; apiVersion: string; businessAccountId: string }; googleSignIn?: GoogleSignInConfig }): Application {
  if (options.databaseUrl) process.env.DATABASE_URL = options.databaseUrl;
  const database = createDatabaseClient();
  const queue = new BullMqDispatchQueue(redisConnection(options.redisUrl));
  const webhookQueue = new BullMqWebhookQueue(redisConnection(options.redisUrl));
  const replyQueue = new BullMqReplyQueue(redisConnection(options.redisUrl));
  const audit = new PrismaAuditWriter(database);
  const templateRepository = new PrismaTemplateRepository(database);
  const templates = new TemplateCatalog(templateRepository, audit);
  const templateSync = options.templateProvider
    ? new TemplateSynchronizer(new MetaTemplateSource(options.templateProvider), templateRepository, audit)
    : undefined;
  const campaignService = new CampaignService({
    ...campaignDispatchDependencies(database, queue, audit, templates),
    authoring: {
      repository: new PrismaCampaignDraftRepository(database),
      audit,
      ...(options.campaignApprovalThreshold === undefined ? {} : { approvalThreshold: options.campaignApprovalThreshold }),
      ...(options.activeSenderId === undefined ? {} : { activeSenderId: options.activeSenderId }),
      templates,
    },
  });
  const contactService = new ContactService(new PrismaContactRepository(database), audit);
  const tagService = new TagService(new PrismaTagRepository(database), audit);
  const groupService = new GroupService(new PrismaGroupRepository(database), audit);
  const segmentService = new SegmentService(new PrismaSegmentRepository(database), audit);
  const consentService = new ConsentService(new PrismaConsentRepository(database), audit);
  const contactImportService = new ContactImportService(new PrismaContactImportRepository(database), audit);
  const webhookHandler = new WhatsAppWebhookHttpHandler(
    new WebhookIntake({ events: new PrismaWebhookEventStore(database), queue: webhookQueue }),
    { verifyToken: options.webhookVerifyToken, appSecret: options.webhookAppSecret },
  );
  const server = createApiServer({
    authenticator: new RequestAuthenticatorChain({
      session: new SessionAuthenticator(new PrismaSessionStore(database)),
      apiKey: new ApiKeyAuthenticator(new PrismaApiKeyStore(database)),
    }),
    campaigns: campaignService,
    contacts: contactService,
    tags: tagService,
    groups: groupService,
    segments: segmentService,
    rateLimiter: new InMemoryRateLimiter(100, 60_000),
    webhook: webhookHandler,
    analytics: new CampaignAnalyticsService(new PrismaCampaignAnalyticsRepository(database)),
    queueOperations: new QueueOperations([queue, webhookQueue, replyQueue]),
    consent: consentService,
    contactImports: contactImportService,
    participantLists: new ParticipantListService(new PrismaParticipantListRepository(database), audit, options.activeSenderId),
    templates,
    ...(templateSync ? { templateSync } : {}),
    campaignQueries: new CampaignQueryService(new PrismaCampaignQueryRepository(database)),
    senders: new SenderDirectory(new PrismaSenderRepository(database)),
    accountEvents: new AccountEventLog(new PrismaAccountEventRepository(database)),
    conversations: new ConversationService(new PrismaConversationRepository(database)),
    assignments: new AssignmentService(new PrismaConversationAssignmentRepository(database)),
    conversationContext: new ConversationContextService(new PrismaConversationContextRepository(database)),
    replies: new ReplyService({
      store: new PrismaConversationReplyRepository(database),
      queue: replyQueue,
      policy: new ReplyPolicy({ consent: new PrismaConsentPolicy(database), templates }),
      templates: templateRepository,
    }),
    team: new TeamService(new PrismaTeamRepository(database)),
    ...(options.googleSignIn ? { signIn: googleSignInRoutes(database, options.googleSignIn, options.activeSenderId) } : {}),
    health: new HealthChecks([
      { name: "database", check: async () => { await database.$queryRaw`SELECT 1`; } },
      { name: "redis", check: async () => { await queue.ping(); } },
    ]),
  });
  return {
    server,
    async close() {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      await queue.close();
      await webhookQueue.close();
      await replyQueue.close();
      await database.$disconnect();
    },
  };
}
