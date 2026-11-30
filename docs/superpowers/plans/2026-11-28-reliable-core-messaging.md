# Reliable Core Messaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare a testable MVP foundation for consent-aware, idempotent WhatsApp campaign dispatch without coupling business logic to Prisma, BullMQ, or Meta payloads.

**Architecture:** Keep the modular monolith with explicit application seams. Campaign and messaging modules own business decisions; database, queue, and WhatsApp implementations are adapters behind small interfaces. Workers call application modules and never make independent consent or campaign-state decisions.

**Tech Stack:** TypeScript, Vitest, Zod, Prisma/PostgreSQL, Redis/BullMQ, Meta WhatsApp Cloud API.

**Spec:** `docs/PRD-v1.0.md`, `docs/ARCHITECTURE.md`, `docs/specs/reliable-core-messaging.md`

## Implementation Status

Foundation batch implemented in the current session: runtime configuration, campaign preflight, Prisma schema/client setup, error classification, deterministic idempotent queue adapter, normalized Meta provider seam, webhook verification/intake seam, campaign state controls, readiness checks, and recovery runbook. Remaining work is explicitly tracked below: production BullMQ worker, Prisma migrations/repository consent adapter, complete provider media/error mapping, webhook persistence adapter, API/RBAC, and end-to-end infrastructure verification.

## Global Constraints

- Use the official WhatsApp Business Platform Cloud API through a normalized provider adapter.
- Bulk sends and webhook processing are asynchronous and durable.
- Recheck consent and suppression immediately before dispatch.
- Use stable idempotency keys and deduplicate provider events.
- Keep raw provider payloads inside adapters.
- Preserve the modular monolith; do not introduce microservices.
- Never commit secrets or production personal data.

## Review Focus

- A queue retry must not create a duplicate logical send — covered by queue adapter and dispatch integration tests.
- A recipient who opts out after audience creation must be suppressed — covered by eligibility tests at dispatch time.
- A duplicate webhook must not create duplicate state changes — covered by webhook deduplication tests.
- A transient provider failure must retry, while policy/validation failures must not — covered by provider error classification tests.
- A partial campaign failure must be resumable without replaying successful recipients — covered by worker recovery tests.

### Task 1: Stabilize the local test and configuration foundation

**Files:**
- Modify: `package.json`, `vitest.config.ts`, `tsconfig.json`
- Create: `.env.example`, `src/platform/config.ts`, `tests/platform/config.test.ts`
- Modify: `README.md`

**Interfaces:**
- Produces `loadConfig(env: NodeJS.ProcessEnv): AppConfig`.
- `AppConfig` requires `NODE_ENV`, `DATABASE_URL`, `REDIS_URL`, `WHATSAPP_API_VERSION`, and `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.

- [ ] Write failing tests for required variables, safe defaults, and invalid values.
- [ ] Run the focused config test and confirm it fails.
- [ ] Implement runtime configuration parsing without logging secret values.
- [ ] Fix Vitest discovery/configuration so the focused test runs in the repository environment.
- [ ] Run `npm run typecheck` and the focused test.

### Task 2: Define persistence-neutral campaign and consent ports

**Files:**
- Create: `src/modules/campaigns/domain/types.ts`
- Create: `src/modules/campaigns/application/campaign-preflight.ts`
- Create: `src/modules/contacts/domain/types.ts`
- Create: `tests/campaigns/campaign-preflight.test.ts`

**Interfaces:**
- `CampaignRepository.getForDispatch(campaignId: string): Promise<CampaignForDispatch>`.
- `RecipientSnapshotRepository.list(campaignId: string): Promise<readonly CampaignRecipientSnapshot[]>`.
- `ConsentPolicy.check(input: ConsentCheckInput): Promise<ConsentDecision>`.
- `CampaignPreflight.validate(campaignId: string): Promise<ValidatedCampaign>`.

- [ ] Test missing campaign, invalid state, missing approval, invalid template, and suppressed recipients.
- [ ] Implement the preflight module using ports, not Prisma types.
- [ ] Return a validated command suitable for `CampaignDispatch`.
- [ ] Verify tests and typecheck.

### Task 3: Add PostgreSQL/Prisma persistence adapters

**Files:**
- Create: `prisma/schema.prisma`
- Create: `prisma/migrations/`
- Create: `src/adapters/database/prisma-client.ts`
- Create: `src/adapters/database/campaign-repository.ts`
- Create: `src/adapters/database/recipient-snapshot-repository.ts`
- Create: `src/adapters/database/consent-policy.ts`
- Create: `tests/adapters/database/*.test.ts`

**Interfaces:**
- Adapters satisfy the ports from Task 2.
- Database records include campaign state, recipient snapshot ID, consent history, suppression state, provider IDs, and audit timestamps.

- [ ] Add schema tests for unique campaign recipient snapshot IDs and provider event IDs.
- [ ] Add migrations and generated client configuration.
- [ ] Implement transaction-safe campaign snapshot reads and consent checks.
- [ ] Verify with adapter tests against a test database or documented local substitute.

### Task 4: Implement durable queue and retry classification

**Files:**
- Create: `src/modules/messaging/application/error-classification.ts`
- Create: `src/adapters/queue/dispatch-queue.ts`
- Create: `src/workers/campaign-dispatch-worker.ts`
- Create: `tests/messaging/error-classification.test.ts`
- Create: `tests/workers/campaign-dispatch-worker.test.ts`

**Interfaces:**
- `DispatchQueue.enqueue(job: DispatchJob): Promise<EnqueueResult>` remains idempotent by key.
- `DispatchWorker.process(job: DispatchJob): Promise<RecipientOutcome>`.
- `classifyProviderError(error: unknown): DispatchFailureClass`.

- [ ] Test duplicate enqueue, transient retry, permanent failure, policy failure, and worker restart recovery.
- [ ] Implement BullMQ adapter with bounded concurrency, backoff, timeout, and dead-letter metadata.
- [ ] Implement worker orchestration through application interfaces only.
- [ ] Verify queue behavior with a deterministic fake before Redis integration.

### Task 5: Add normalized WhatsApp provider seam and Meta adapter

**Files:**
- Create: `src/modules/whatsapp/domain/provider.ts`
- Create: `src/adapters/whatsapp/meta-cloud-api.ts`
- Create: `tests/whatsapp/meta-cloud-api.test.ts`

**Interfaces:**
- `WhatsAppProvider.send(message: ProviderOutboundMessage): Promise<ProviderSendResult>`.
- `WhatsAppProvider.normalizeStatus(payload: unknown): readonly NormalizedStatusEvent[]`.
- Raw Meta request/response types remain private to the adapter.

- [ ] Test text/template payload mapping, provider IDs, rate limits, and representative error classification.
- [ ] Implement the adapter with injected HTTP transport and configuration.
- [ ] Verify no raw provider payload type crosses the module seam.

### Task 6: Implement verified, deduplicated webhook intake

**Files:**
- Create: `src/modules/webhooks/application/webhook-intake.ts`
- Create: `src/modules/webhooks/domain/types.ts`
- Create: `src/adapters/webhooks/meta-signature.ts`
- Create: `tests/webhooks/webhook-intake.test.ts`

**Interfaces:**
- `WebhookIntake.accept(request: VerifiedWebhookRequest): Promise<WebhookAcceptance>`.
- `WebhookEventStore.insertIfNew(event: NormalizedWebhookEvent): Promise<InsertResult>`.
- `WebhookQueue.enqueue(eventId: string): Promise<void>`.

- [ ] Test invalid signature, duplicate event, persistence-before-ack, and enqueue failure.
- [ ] Implement signature verification and event normalization at the adapter seam.
- [ ] Persist quickly, deduplicate by provider event ID, and enqueue asynchronous processing.
- [ ] Verify tests and typecheck.

### Task 7: Add campaign controls, audit, and release checks

**Files:**
- Create: `src/modules/campaigns/application/campaign-controls.ts`
- Create: `src/platform/audit.ts`
- Create: `src/platform/health.ts`
- Create: `docs/runbooks/reliable-messaging.md`
- Create: `tests/campaigns/campaign-controls.test.ts`

**Interfaces:**
- `CampaignControls.pause/resume/cancel` enforce explicit state transitions and audit each change.
- `HealthChecks.readiness()` verifies database and queue connectivity without exposing credentials.

- [ ] Test invalid transitions, authorization decisions, idempotent control requests, and audit records.
- [ ] Implement controls and readiness checks behind adapters.
- [ ] Document deployment variables, retry handling, dead-letter review, backup, and recovery.
- [ ] Run typecheck, all tests, lint/format checks if added, and a clean-diff review.

## Known Gaps After This Plan

Shared inbox, ticketing, automation, AI/RAG, multiple senders, multi-tenancy, and alternate BSPs remain later phases from the PRD. They should receive separate plans when the reliable messaging MVP is proven.
