# Reliable Messaging Runbook

## Before enabling sending

- Set `DATABASE_URL`, `REDIS_URL`, `WHATSAPP_API_VERSION`, and webhook verification settings.
- For the sender worker, set `WHATSAPP_ACCESS_TOKEN`, the internal `WHATSAPP_SENDER_ID`, and Meta's `WHATSAPP_PHONE_NUMBER_ID` in the runtime environment.
- Run database migrations and verify readiness for PostgreSQL and Redis.
- Confirm consent and suppression data exists before creating a campaign.

## Local infrastructure

Run `docker compose up -d postgres redis`. The default local connection values
match `.env.example`; replace them before sharing the environment or deploying.

## Contact imports and consent

Import through `POST /api/v1/contacts/import/previews` before committing any
contacts. Send `fileName`, base64-encoded CSV or XLSX content, and a mapping
object with `phone` plus optional `name`. Preview results contain per-row
validation errors and exact-number duplicates. The service stores normalized
row data and reports only; it never stores the source file or evaluates XLSX
formulas.

Commit a reviewed preview with `POST /api/v1/contacts/import/previews/:id/commit`.
Valid non-duplicates persist in batches of 500. Commit retries are safe. If a
preview remains `PENDING` after a client or network failure, retry its commit
endpoint with the same preview ID. Do not create a second preview unless the
source data changed.

Record opt-in or opt-out history through
`POST /api/v1/contacts/:id/consent`. Include sender ID, status, source, and
scope. Consent records are append-only. Dispatch uses the latest event for the
organization, sender, and contact; an opt-out suppresses a recipient even when
that recipient already exists in a campaign snapshot.

## Create a campaign draft

`POST /api/v1/campaigns` accepts an authenticated `campaign:write` caller and
creates a DRAFT from contact IDs in that caller's organization. The first draft
contract supports text messages; template drafts require the approved template
catalog. Example body:

```json
{
  "name": "Service update",
  "senderId": "<configured-sender-uuid>",
  "message": { "kind": "text", "body": "Your service update is ready." },
  "contactIds": ["<contact-uuid>"]
}
```

The repository stores each contact's current E.164 number in the campaign
recipient snapshot within the same database transaction as draft creation.
Consent is checked again during dispatch and immediately before each send.

After migrations and Prisma client generation, run the API with `npm run start:api`
and the messaging worker separately with `npm run start:worker`. The worker consumes
both WhatsApp send and webhook-processing queues. Configure the
internal sender UUID to match each campaign's `senderId`; the worker rejects jobs
for a different sender. `WHATSAPP_PHONE_NUMBER_ID` is the provider-facing Meta ID.
Set `WHATSAPP_WORKER_CONCURRENCY` for concurrency (default: 5), and
`WHATSAPP_RATE_LIMIT_MAX` / `WHATSAPP_RATE_LIMIT_DURATION_MS` for the queue-wide
send pace (defaults: 10 jobs per 1,000 ms). Choose limits that fit the configured
sender's provider limits and account quality.
When Meta responds with HTTP 429 and a valid `Retry-After` header, the worker
temporarily rate-limits the queue for that duration before retrying.

Campaign controls are available through `POST /api/v1/campaigns/:id/pause`,
`/resume`, and `/cancel`. Paused jobs move back to the delayed queue and check
campaign state again after five seconds; resume makes them eligible to run.
Cancellation prevents jobs that have not started from sending. A provider call
already in flight may still finish, so reconcile its recipient outcome afterward.

The worker rechecks consent immediately before sending and records recipient
outcomes in `MessageSendOutcome`. Campaigns become `COMPLETED` when all queued
recipients reach a terminal outcome. Normalized Meta status webhooks advance those
outcomes through sent, delivered, and read states. Webhook events whose provider
message ID has not been recorded yet are retried; review exhausted webhook jobs
before replaying them. Each provider attempt first claims a durable outcome row
and sends its idempotency key as callback data. This prevents an automatic retry
from resending an ambiguous attempt; status webhooks can reconcile it even when
the send response was not saved. Attempts left in `SENDING` or `UNKNOWN` still
need operator review if no status webhook arrives.

## Failed sends

1. Inspect the recipient outcome and its failure class.
2. `RETRYABLE` outcomes represent explicit provider rate limits and are retried with bounded backoff.
3. Do not retry validation, policy/consent, or permanent failures automatically.
4. `SENDING` or `UNKNOWN` means the provider may have accepted the message. Check its status webhook and provider logs before any manual replay.
5. Review dead-letter jobs before replaying them.
6. Use the campaign recipient snapshot and idempotency key when reconciling a retry.

## Webhook incidents

- Verify the request signature before parsing business events.
- Check the provider event ID for deduplication.
- Persist the event before acknowledging the request.
- Duplicate provider deliveries re-enqueue events after exhausted queue jobs, allowing provider retries to recover queue or worker failures. Processed events remain idempotent and are acknowledged without applying status effects twice.
- For manual recovery, replay only persisted events that have not completed processing.
- Check structured `webhook_event_ignored` records for valid deliveries that contain no recognized status updates; malformed status records are safely ignored and logged without retrying indefinitely.

## Replies from the inbox

- `ConversationReply.status` `QUEUED` waits for the worker, `SENDING` was handed to Meta, and `UNKNOWN` may have reached the customer. Never requeue `SENDING` or `UNKNOWN` by hand; a delivery webhook settles them.
- `failureCode` is a gateway reason such as `WINDOW_CLOSED` or Meta's numeric error code. The inbox explains the common ones.
- `conversation_replies_recovered` in the worker log means jobs were lost or a worker stopped while sending. If it repeats, check Redis and the worker's memory.

## Conversation owners

- A conversation's owner is in `Conversation.assigneeId`; every change is in `AuditLog` as `conversation.assignment.changed` with `from`, `to` and `actorId`.
- Deactivating a member, or changing them to a role that cannot answer conversations, returns their open conversations to unassigned in the same transaction. `actorId` is null when the gateway changed the owner by itself. Resolved conversations keep their owner until the customer writes again.
- Only active administrators and agents can own conversations.

## Conversations and retention

- `webhook_message_unmatched` means a customer message was not stored: `unknown_sender` is a phone number the gateway does not have, `unidentified` a message without a number, user ID or reply context.
- `Storing a conversation message failed (...)` names only the error type, because a database error can quote the message. The webhook is retried.
- The worker deletes message content older than `MESSAGE_RETENTION_DAYS` (default 365) at start and every hour, and logs the counts as `message_retention_applied`. This includes raw webhook payloads, so an older webhook can no longer be replayed. Backups are not covered; expire them by the same policy.

## Recovery

- Stop dispatch workers before database restoration or queue replay.
- Restore PostgreSQL from a verified backup.
- Verify recipient snapshots, consent history, and webhook event IDs.
- Restart workers and monitor duplicate prevention and dead-letter counts.

## Campaign analytics and operations

- `GET /api/v1/analytics/campaigns?campaignId=<uuid>` returns a campaign report. Use `from` and/or `to` ISO-8601 timestamps for a time-period report. Reports require `analytics:read` and always scope to the caller's organization.
- Time-period recipient outcomes are selected by send-attempt creation time; reply rows are selected by provider reply time. Sent counts include SENT, DELIVERED, and READ outcomes. Delivery rate is delivered/sent, read rate is read/delivered, and reply rate is unique replying recipients/delivered.
- `GET /api/v1/analytics/campaigns/export.csv` accepts the same filters and exports recipient outcome rows. CSV fields are quoted and spreadsheet formulas are neutralized.
- Inbound replies count only when Meta provides `messages[].context.id` linking the reply to an outbound provider message. Message contents are not stored in the reply attribution table.
- `GET /api/v1/operations/queues` requires `operations:read` and reports waiting, active, delayed, failed, and completed job counts plus up to 10 recent failure reasons. Review a failure before replaying it; queue job payloads are not exposed by this endpoint.

## Database backup and restore check

Keep backups outside the database host and apply the organization's retention policy. For a local Compose backup, create a host-side `backups` directory, then write a custom-format dump inside the PostgreSQL container and copy it out:

```powershell
New-Item -ItemType Directory -Force backups | Out-Null
docker compose exec -T postgres sh -c 'pg_dump --format=custom -U postgres -d whatsapp_gateway -f /tmp/whatsapp_gateway.dump'
docker compose cp postgres:/tmp/whatsapp_gateway.dump ./backups/whatsapp_gateway.dump
```

Exercise restoration only into a separate verification database. The following commands do not overwrite `whatsapp_gateway`:

```powershell
docker compose cp ./backups/whatsapp_gateway.dump postgres:/tmp/whatsapp_gateway.dump
docker compose exec -T postgres createdb -U postgres whatsapp_gateway_restore_check
docker compose exec -T postgres pg_restore --exit-on-error --no-owner -U postgres -d whatsapp_gateway_restore_check /tmp/whatsapp_gateway.dump
docker compose exec -T postgres psql -U postgres -d whatsapp_gateway_restore_check -c 'SELECT count(*) FROM "WebhookEvent";'
docker compose exec -T postgres dropdb -U postgres whatsapp_gateway_restore_check
```

Record the dump timestamp, restore result, and row-count check with the release evidence. Transfer the dump to protected off-host storage and verify its checksum after transfer. Never run restore checks against the production database name.
