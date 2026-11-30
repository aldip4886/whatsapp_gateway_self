# Codebase Architecture

## Intent

WhatsApp Gateway is implemented as a modular monolith with independently scalable workers. The first implementation slice is Reliable Core Messaging: contact eligibility, campaign preparation, durable dispatch, provider integration, webhook reconciliation, and campaign outcomes.

The architecture optimizes for three properties:

- **Leverage:** a small interface gives callers a large amount of behavior.
- **Locality:** business rules and their verification stay concentrated in one module.
- **Testability:** tests cross the same seam as production callers.

## Target structure

```text
apps/
  web/                 # dashboard and versioned REST entry points
  worker/              # queue consumers and scheduled work

packages/
  platform/            # auth, RBAC, audit, config, observability
  contacts/            # contact identity, import, consent, suppression
  campaigns/           # lifecycle, audience, approval, recipient snapshot
  messaging/           # dispatch orchestration and normalized message behavior
  whatsapp/            # provider interface and Meta adapter
  webhooks/            # verification, deduplication, intake
  analytics/           # outcome projections and exports
  database/            # Prisma adapter and migrations
  shared/              # IDs, time, validation, and error primitives

infrastructure/
  docker/
  monitoring/
  scripts/
```

The repository may begin with these modules under one TypeScript workspace. The directory layout expresses module ownership; it does not require premature package extraction or microservices.

## Primary seam: CampaignDispatch

`CampaignDispatch` is the highest-value seam for the first vertical slice. It turns a validated campaign command into safe recipient jobs.

Its interface owns these invariants:

- approval is required above the configured recipient threshold;
- each recipient is identified by an immutable campaign recipient snapshot;
- suppression is rechecked immediately before queueing;
- each logical send receives a stable idempotency key derived from the campaign and recipient snapshot;
- duplicate recipient snapshots are rejected before any job is queued;
- only eligible recipients become jobs;
- the dispatch outcome is recorded as an audit event.

Callers do not need to know how eligibility is stored, how jobs are queued, or how audit events are persisted. Those concerns are adapters behind the interface.

The seam is tested through `CampaignDispatch.dispatch`. Tests replace the eligibility, queue, and audit adapters with deterministic implementations rather than reaching into module internals.

## Module responsibilities

### Contacts

Owns normalized E.164 identity, duplicate detection, tags, groups, segments, consent history, and suppression. Its deep operation is eligibility resolution: callers ask for eligible recipients and do not reproduce consent or suppression rules.

### Campaigns

Owns campaign state transitions, audience validation, immutable recipient snapshots, approval threshold, scheduling, and campaign controls. Controllers must not mutate campaign state directly.

### Messaging

Owns the application behavior that converts a validated campaign into durable logical sends. It handles idempotency, queue selection, retry classification, pacing policy, and recipient outcomes while hiding queue and provider details.

### WhatsApp

Defines a provider-neutral interface for text, templates, media, and normalized status events. The Meta Cloud API implementation is an adapter. Raw Meta payloads must not cross into domain or application modules.

### Webhooks

Separates intake from processing. Intake verifies signatures, deduplicates provider events, persists them, and acknowledges quickly. A worker later processes the event and updates normalized outcomes.

### Platform

Owns authentication, granular RBAC, organization/sender context, audit, configuration, correlation IDs, health checks, metrics, and structured logging.

### Persistence and infrastructure

Prisma/PostgreSQL, Redis/BullMQ, object storage, and provider clients are adapters. Their types and failure details stay behind the module interfaces that use them.

## Dependency direction

```text
Web/API entry points
        ↓
Application modules
        ↓
Domain models and interfaces
        ↓
Adapters: database, queue, provider, storage
```

Prisma types, BullMQ types, and raw provider payloads must not leak into domain or application interfaces. Workers call application modules; they do not make independent domain decisions.

## Reliability rules

- Use at-least-once job execution with idempotency keys.
- Persist durable state before external side effects where the workflow requires it.
- Classify errors as transient, permanent, policy/consent, validation, or provider-limit.
- Retry only safe transient failures with bounded backoff.
- Deduplicate inbound provider events.
- Recheck suppression at dispatch time.
- Keep campaign lifecycle transitions explicit and auditable.
- Treat reliability, consent, auditability, observability, and recovery as release gates.

## Implementation sequence

1. Foundation: authentication, RBAC, configuration, database adapter, health checks.
2. Contacts: import, normalization, consent, suppression.
3. Provider: normalized interface and Meta adapter.
4. Campaigns: draft, audience, preflight, snapshot, approval.
5. Dispatch: queues, idempotency, retry, pacing, pause/resume/cancel.
6. Webhooks: signature verification, deduplication, persistence, reconciliation.
7. Analytics: projections, metrics, export, and release verification.

## Deferred capabilities

Shared inbox, ticketing, visual automation, AI/RAG, multi-tenancy, multiple senders, alternate BSPs, and microservice extraction remain later phases. They may add new modules or adapters only when a real variation justifies a new seam.
