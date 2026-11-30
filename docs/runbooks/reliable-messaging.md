# Reliable Messaging Runbook

## Before enabling sending

- Set `DATABASE_URL`, `REDIS_URL`, `WHATSAPP_API_VERSION`, and webhook verification settings.
- For the sender worker, set `WHATSAPP_ACCESS_TOKEN`, the internal `WHATSAPP_SENDER_ID`, and Meta's `WHATSAPP_PHONE_NUMBER_ID` in the runtime environment.
- Run database migrations and verify readiness for PostgreSQL and Redis.
- Confirm consent and suppression data exists before creating a campaign.

## Local infrastructure

Run `docker compose up -d postgres redis`. The default local connection values
match `.env.example`; replace them before sharing the environment or deploying.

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
- Replay only persisted events that have not completed processing.

## Recovery

- Stop dispatch workers before database restoration or queue replay.
- Restore PostgreSQL from a verified backup.
- Verify recipient snapshots, consent history, and webhook event IDs.
- Restart workers and monitor duplicate prevention and dead-letter counts.
