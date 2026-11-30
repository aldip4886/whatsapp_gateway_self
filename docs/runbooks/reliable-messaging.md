# Reliable Messaging Runbook

## Before enabling sending

- Set `DATABASE_URL`, `REDIS_URL`, `WHATSAPP_API_VERSION`, and webhook verification settings.
- Confirm the Meta access token and sender configuration are stored outside the repository.
- Run database migrations and verify readiness for PostgreSQL and Redis.
- Confirm consent and suppression data exists before creating a campaign.

## Local infrastructure

Run `docker compose up -d postgres redis`. The default local connection values
match `.env.example`; replace them before sharing the environment or deploying.

## Failed sends

1. Inspect the recipient outcome and its failure class.
2. Retry only `TRANSIENT` and provider-limit failures after bounded backoff.
3. Do not retry validation, policy/consent, or permanent failures automatically.
4. Review dead-letter jobs before replaying them.
5. Use the campaign recipient snapshot and idempotency key when reconciling a retry.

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
