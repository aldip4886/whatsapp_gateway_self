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
Those scripts read only the shell environment; to load `.env`, run
`node --env-file=.env node_modules/tsx/dist/cli.mjs src/api/main.ts` (and
`src/workers/main.ts` for the worker).

To try the admin pages without Meta credentials, run `npm run db:seed:dev`
after migrating. It refuses production and non-local database hosts, then
creates a development organization, sender, tags, groups, six opted-in contacts,
four approved templates, and a seven-day admin session. It prints
`WHATSAPP_SENDER_ID` for the API and a `wgw_session` cookie value for the
browser, and saves the cookie value to the git-ignored `.dev-session`. Treat
that value as a password: the database keeps only its hash.
Start the web app from `apps/web` with
`DEV_LOGIN=1 API_ORIGIN=http://localhost:3000 npx next dev -p 3001 -H localhost`,
then open `http://localhost:3001/dev-login` to sign in with that session. The
route answers 404 unless the server runs `next dev` with `DEV_LOGIN=1` and the
request uses a loopback host; `-H localhost` keeps the dev server off the LAN.
Without `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_BUSINESS_ACCOUNT_ID`, the template
sync button answers 503 and the seeded catalog stays as it is.

To use a real Meta number, follow `docs/runbooks/meta-credentials-setup.md`.
`npm run sender:register` asks Meta to confirm the phone number belongs to the
business account, then registers it and prints `WHATSAPP_SENDER_ID`.
`npm run db:drift` checks that a migrated database matches the Prisma schema.

## Contact import API

Create a preview before persisting contacts. `POST /api/v1/contacts/import/previews`
requires `contact:write` and accepts JSON with `fileName`, `contentBase64`, and
`mapping`. `mapping.phone` is required; `mapping.name` is optional. Supported
files are CSV and XLSX. The base64 payload is limited to approximately 5 MB of
decoded input. The response reports valid, duplicate, and invalid rows without
storing the uploaded binary.

Commit a preview with `POST /api/v1/contacts/import/previews/:id/commit`.
Only valid, non-duplicate rows persist. Retrying a commit is safe and returns
the same counts. Retrieve active contacts through `GET /api/v1/contacts` with
optional `query`, `page`, and `limit`; delete a contact with
`DELETE /api/v1/contacts/:id`. Deleted identities are retained and restored
when explicitly re-imported.

## Contact import preview UI

The admin preview UI lives in `apps/web`. Start the API on port 3000, then run:

```powershell
cd apps/web
npm install
npm run dev
```

The UI proxies `/api/v1` to `http://localhost:3000` and forwards the
authenticated session cookie. Set `API_ORIGIN` to the API origin for deployment.
It supports CSV/XLSX selection, explicit phone/name mapping, bounded row
preview, and retry-safe commit using the returned preview ID.

`/campaigns` lists DRAFT campaigns and creates or edits one: name, sender ID,
a text, approved-template, or media message (template variables are labelled
by component and the body can be previewed), and exactly one audience source.
Saving re-resolves the recipient snapshot and clears any earlier approval.
`/segments` creates and edits saved segments with tag, group, and contact-field
rules.

`/templates` lists the template catalog (`GET /api/v1/templates`,
`template:read`) with status, variables, and a body excerpt. Its sync button
calls `POST /api/v1/templates/sync` and shows the counts plus each skipped
template with its reason.

## Template catalog API

Campaign managers can upsert a provider template at
`PUT /api/v1/templates/:providerTemplateId`. The JSON body requires `name`,
`language`, `category` (`AUTHENTICATION`, `MARKETING`, or `UTILITY`), `status`
(`APPROVED`, `PENDING`, `REJECTED`, or `PAUSED`), and a string `variables`
array. Each update writes an immutable `TemplateChange` history row and audit
event. Catalog entries are unique per template name and language, so the same
`providerTemplateId` can be stored once per language. Campaign preflight
rejects templates that are missing in the selected language, unapproved, or
have a non-exact variable set.

When `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_BUSINESS_ACCOUNT_ID` are set,
`POST /api/v1/templates/sync` (`template:write`) mirrors the WhatsApp Business
Account templates into the catalog. It returns `created`, `updated`,
`unchanged`, `deactivated`, and `skipped` (with a reason per template).
Variable keys name the component they fill: body `"1"`, `"2"` or
`"first_name"`, header text `"header.1"`, media header `"header.image"` (an
HTTPS URL; also `video` and `document`), and URL button `"button.<index>"`.
Campaign `variables` must use the same keys. Templates with OTP, copy-code, or
flow buttons, or a location header, are skipped.
Sendable entries that no longer exist at Meta are set to `PAUSED`. See
`docs/adr/0003-template-catalog-provider-sync.md`.

`POST /api/v1/campaigns` accepts normalized `text`, `template`, and `media`
messages. Template drafts are checked against the approved catalog. Media
drafts support `image`, `document`, and `video`, and require an HTTPS `url`.

Schedule a draft with `POST /api/v1/campaigns/:id/schedule` and a future ISO
`scheduledAt` timestamp. This records the schedule and moves the campaign to
`SCHEDULED`; durable delayed execution is handled by the dispatch worker.

Assign a contact tag with `POST /api/v1/contacts/:id/tags` using a `name`.
Assign a contact to a group with `POST /api/v1/contacts/:id/groups` using a
`name`. Create a saved segment with `POST /api/v1/segments`; it accepts a
`name`, `match` (`ANY` or `ALL`), and one or more `tagIds`, `groupIds`, or
`fieldRules`. A field rule is `{ field, operator, value }` where `field` is
`name` (case-insensitive) or `phoneE164`, and `operator` is `EQUALS`,
`STARTS_WITH`, or `CONTAINS`; phone values include the leading `+`, for example
`+6221`.
Replace its complete rule set with `PATCH /api/v1/segments/:id` using the same
payload. List tags and groups with `GET /api/v1/tags` and `GET /api/v1/groups`
(`contact:read`). List campaigns with `GET /api/v1/campaigns` (optional
`?state=DRAFT`) and read one with `GET /api/v1/campaigns/:id`
(`campaign:read`); each includes its message, recipient count, and the stored
`audience` selection (`null` for campaigns created before it was stored). List available saved segments with `GET /api/v1/segments`. Create a campaign with exactly one audience source: `contactIds`, `tagIds`,
`groupIds`, or `segmentIds`. Tag, group, and segment audiences resolve active
contacts in the authorized organization before their recipient snapshot is
written.

Edit a campaign draft with `PATCH /api/v1/campaigns/:id` using the same
payload as creation. Only a `DRAFT` campaign in the authorized organization can
be edited. The operation replaces its recipient snapshot atomically and clears
any earlier approval.

Preview a personalized template body with `POST /api/v1/campaigns/preview`.
It accepts `body` plus string `variables`, returns `rendered`, and lists each
unresolved placeholder once in `missingVariables`. To preview a catalog
template instead, send `templateId`, `language`, and `variables`; this renders
the stored body (synchronized from Meta or set with the optional `body` field
of `PUT /api/v1/templates/:providerTemplateId`) and requires `template:read`.
Named (`{{firstName}}`) and positional (`{{1}}`) placeholders are supported.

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
