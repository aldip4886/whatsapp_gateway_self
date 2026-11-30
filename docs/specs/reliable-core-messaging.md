# Spec: Reliable Core Messaging MVP

## Problem Statement

WhatsApp Gateway needs a dependable first vertical slice for consent-based communication. Administrators must be able to manage eligible contacts, create and validate campaigns, queue messages safely, send through the official Meta WhatsApp Business Platform Cloud API, process provider webhooks, and inspect measurable outcomes.

The repository is currently documentation-only. This spec defines the first implementation seam and the behavior that future modules must preserve: reliable, measurable, controllable messaging without duplicate sends or consent violations.

## Solution

Build one Reliable Core Messaging vertical slice covering contact eligibility, consent, campaign creation and validation, recipient snapshots, campaign lifecycle, durable queues, a normalized provider adapter, webhook reconciliation, audit events, and basic analytics.

The initial deployment supports one organization, one WABA, and one active sender. Boundaries must remain extensible for future multi-tenant and multi-sender support without implementing that complexity in the MVP.

## User Stories

1. As an administrator, I want authenticated access governed by my role, so that platform operations use least privilege.
2. As an administrator, I want to manage contacts, so that audiences use maintained business data.
3. As a campaign manager, I want WhatsApp numbers normalized to E.164, so that provider delivery uses a consistent identity.
4. As a campaign manager, I want duplicate detection and merge guidance, so that one person is not targeted twice because of data quality.
5. As a campaign manager, I want consent records with source, scope, and timestamps, so that eligibility decisions are explainable.
6. As a contact owner, I want opt-out to create durable suppression, so that future dispatch cannot contact me accidentally.
7. As a campaign manager, I want CSV/XLSX import with mapping, preview, validation, progress, and error reporting, so that large imports are safe and recoverable.
8. As a campaign manager, I want tags, groups, and segments, so that relevant audiences can be selected efficiently.
9. As a campaign manager, I want to create a draft campaign with sender, message, audience, and schedule, so that a send can be reviewed first.
10. As a campaign manager, I want only approved templates and supported message types accepted, so that sends follow provider policy.
11. As a campaign manager, I want personalized previews and variable validation, so that missing data is caught before launch.
12. As a campaign manager, I want preflight checks for consent, suppression, template approval, sender configuration, provider limits, and audience size, so that invalid sends are blocked.
13. As a campaign manager, I want recipients frozen into a campaign snapshot, so that later segment changes do not silently change the target.
14. As an approver, I want campaigns above 1,000 recipients to require approval by default, so that high-volume sends have a human checkpoint.
15. As a campaign manager, I want to schedule or send a validated campaign, so that communication occurs at the intended time.
16. As a campaign manager, I want to pause, resume, or cancel a campaign, so that operational mistakes can be controlled.
17. As an operator, I want each recipient send represented by a durable job, so that work survives request completion and worker restarts.
18. As an operator, I want concurrency and pacing controlled by provider limits and sender health, so that delivery quality is protected.
19. As an operator, I want transient failures retried with backoff and permanent or policy failures classified without retry, so that recovery is safe.
20. As an operator, I want an idempotency key per logical send, so that retries never create duplicate messages.
21. As an integration operator, I want provider calls behind a normalized adapter, so that business logic is independent of raw Meta payloads.
22. As an integration operator, I want webhook signatures verified, so that untrusted requests cannot mutate state.
23. As an integration operator, I want provider events deduplicated, so that webhook retries do not create duplicate outcomes.
24. As an integration operator, I want events persisted and acknowledged quickly before asynchronous processing, so that bursts do not cause timeouts or data loss.
25. As a campaign manager, I want recipient-level status, provider IDs, timestamps, and error reasons, so that outcomes can be investigated.
26. As an analyst, I want sent, delivered, read, failed, and reply metrics, so that campaign performance is measurable.
27. As an analyst, I want campaign results exportable, so that reporting can happen outside the application.
28. As an administrator, I want consent, audience, template, permission, integration, and campaign changes audited, so that sensitive operations are accountable.
29. As an operator, I want structured logs, health checks, metrics, and failure review, so that production incidents are diagnosable.
30. As a product owner, I want Docker Compose deployment with backups and recovery guidance, so that the MVP can be operated reliably.

## Implementation Decisions

- Use one vertical slice spanning eligibility, campaign application logic, durable queue dispatch, provider adapter, webhook processing, and campaign analytics outcome.
- Use a modular monolith with independently scalable workers. Do not split into microservices without a proven scale, team, or operational boundary.
- Start with one organization, one WABA, and one active sender. Keep provider account and sender concepts separate from campaign data.
- Use normalized E.164 phone identity and preserve contact merge and consent history.
- Model consent as event history with source, scope, timestamp, and opt-out information. Suppression overrides audience membership and is checked immediately before dispatch.
- Use the explicit campaign state machine: DRAFT, SCHEDULED, QUEUED, RUNNING, COMPLETED, PAUSED, CANCELLED, and FAILED. Validate every transition.
- Freeze an immutable recipient snapshot for each campaign run. Re-evaluate suppression before each send job executes.
- Require preflight validation for consent, suppression, templates, variables, sender configuration, provider limits, and audience size. Require approval above 1,000 recipients by default; make the threshold configurable.
- Separate durable queues by workload. The first slice implements campaign dispatch, WhatsApp send, and webhook processing queues; other queues remain reserved for later phases.
- Use at-least-once execution with idempotency keys, controlled concurrency, exponential backoff, timeouts, dead-letter or failure review, and worker restart recovery.
- Classify errors as transient, permanent, policy/consent, validation, and provider-limit failures. Retry only safe classes.
- Define a provider interface for text, template, and media sending plus normalized status events. Keep raw Meta payloads inside the adapter.
- Verify webhook signatures, deduplicate events, persist accepted events quickly, acknowledge them, and process business effects asynchronously.
- Use /api/v1 contracts with runtime validation, scoped machine authentication, consistent errors, rate limits, and idempotency for send-capable operations.
- Enforce server-side granular RBAC, secure secret management, upload validation, audit logs, and suppression rules.
- Use PostgreSQL/Prisma for durable state, Redis/BullMQ for queues and delayed jobs, object storage for media, and Docker Compose for the initial deployment.
- Include structured logs, correlation IDs, health checks, metrics, error tracking, queue visibility, and a recovery runbook.

## Testing Decisions

- Test external behavior at the highest seam: campaign dispatch and webhook reconciliation through application-level interfaces, with provider and queue boundaries replaced by deterministic fakes.
- Unit-test phone normalization, consent eligibility, suppression precedence, variables, audience resolution, state transitions, approval threshold, error classification, and permissions.
- Integration-test persistence, recipient snapshots, idempotency, queue behavior, provider normalization, signature verification, event deduplication, retries, and outcome reconciliation.
- Add end-to-end coverage for authentication, contact import, campaign creation, validation, approval, schedule/send, pause/resume/cancel, webhook updates, and export.
- Add load tests for a 1,000-recipient campaign, webhook bursts, queue throughput, worker restart, and PostgreSQL/Redis pressure.
- Add security tests for authorization, secrets, input/upload validation, webhook forgery, rate limits, and suppression bypass attempts.
- There is no application test prior art yet; establish the first harness around this vertical slice and preserve the seam for later modules.

## Out of Scope

- Shared inbox, agent assignment, ticketing, SLA workflows, and realtime agent UI.
- Visual automation builder and production workflow execution.
- AI chatbot, RAG ingestion, embeddings, summaries, sentiment, and agent copilot.
- Multi-tenant implementation, multiple WABAs, multiple active senders, and alternate BSP production adapters.
- Unofficial clients, scraping, unsolicited bulk messaging, or bypassing consent/provider policy.
- Premature microservice extraction or orchestration beyond Docker Compose.
- PDF reporting, advanced analytics, and broad external integrations beyond provider foundations.
- Unresolved business parameters such as monthly volume, peak rate, retention duration, SLA policy, hosting vendor, and legal approval outcome.

## Further Notes

- Derived from PRD v1.1.0 and the confirmed design decisions.
- Reliability, consent, auditability, observability, and recovery are release gates.
- Before production, complete UU PDP/legal review, confirm WhatsApp Business ownership and credentials, define retention/deletion policy, and validate capacity with load testing.
