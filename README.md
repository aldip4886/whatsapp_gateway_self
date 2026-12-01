# WhatsApp Gateway

A WhatsApp Communication Automation & Customer Support Platform built around the official Meta WhatsApp Business Platform Cloud API.

## Product scope

- **Campaign Manager:** bulk messaging, audiences, templates, scheduling, campaign analytics.
- **Automation Engine:** triggers, conditions, actions, event-based workflows, reminders.
- **Chatbot & AI:** rule-based auto-responder, AI/RAG knowledge assistant, human handoff.
- **Help Desk:** shared inbox, conversation assignment, ticketing, SLA, agent analytics.
- **Contact Management:** import, segmentation, tags, consent/opt-out.
- **Analytics:** sent, delivered, read, failed, reply rate, response/resolution time.

## Architecture decision

Start with a **modular monolith + background workers**, not microservices. Use Redis + BullMQ for queues, retries, scheduling, and async event processing.

## Technology stack

- Next.js + React + TypeScript
- Tailwind CSS + shadcn/ui
- PostgreSQL + Prisma
- Redis + BullMQ
- Socket.IO (realtime inbox)
- Meta WhatsApp Business Platform Cloud API
- OpenAI API / Gemini (AI features, phased)
- pgvector (RAG, phased)
- Docker Compose, Caddy, GitHub Actions
- Sentry; Prometheus/Grafana as scale needs

## Documentation

- [PRD v1.0](docs/PRD-v1.0.md)
- [Codebase architecture](docs/ARCHITECTURE.md)
- [Reliable Core Messaging spec](docs/specs/reliable-core-messaging.md)
- [Reliable messaging runbook](docs/runbooks/reliable-messaging.md)
- [Release checklist](docs/release-checklist.md)
- [Version history](docs/VERSIONING.md)
- [Visual reference overview](docs/REFERENCE-VISUALS.md)
- [Architecture reference diagrams](docs/images/README.md)

## Local configuration

Copy `.env.example` to `.env`, set a unique `POSTGRES_PASSWORD`, its matching
URL-encoded `COMPOSE_DATABASE_URL`, and valid WhatsApp credentials, then start
the full stack with `docker compose up --build -d`.
Compose waits for PostgreSQL and Redis, applies Prisma migrations, then starts
the API and background worker. The API readiness endpoint is
`http://localhost:3000/health/ready`. Keep `.env` out of version control.

For host-based development, start only infrastructure with
`docker compose up -d postgres redis`, generate the Prisma client with
`npm run db:generate`, apply migrations with `npm run db:migrate`, then run the
API and worker separately with `npm run start:api` and `npm run start:worker`.

## Planned delivery

1. Foundation, authentication, database, provider adapter, webhook and queue
2. Contacts and campaign manager
3. Scheduling, retries, message status and analytics
4. Shared inbox, help desk and agent assignment
5. Rule-based automation
6. AI assistant and RAG knowledge base

## Important operating principles

- Use the official WhatsApp Business Platform API.
- Honor consent and opt-out/suppression lists.
- Never send messages synchronously in a web request for bulk campaigns.
- Make processing idempotent and webhook handling resilient.
- Keep AI answers grounded in approved knowledge and hand off when uncertain.

> The reliable messaging slice is under active implementation; inbox, automation,
> and AI capabilities remain planned phases.
