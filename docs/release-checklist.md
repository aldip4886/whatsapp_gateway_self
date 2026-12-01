# Reliable core release checklist

Run the automated gate from a clean working tree with Node.js, npm, Docker Compose, and a copied `.env` available:

```powershell
npm ci
npm run db:generate
npm run release:check
```

The gate validates the Prisma schema, TypeScript, the test suite, and Compose configuration. It does not contact Meta or restore a production backup.

Before release, collect evidence for each operational gate:

- **Reliability:** campaign state and recipient outcome tests pass; queue inspection shows no unexplained failed jobs; the local webhook burst check returns one accepted event and duplicate acknowledgments for the rest.
- **Consent:** record an opt-out and verify dispatch preflight and the worker both suppress it. Confirm the consent audit row contains the actor-scoped organization, contact, sender, status, source, and scope.
- **Auditability:** inspect audit rows for contact creation, consent records, audience snapshots, API-key role grants, campaign approval, dispatch, and lifecycle transitions. Do not include secrets or message content.
- **Observability:** verify `/health/ready`, `GET /api/v1/operations/queues`, structured send/webhook failure logs, and campaign analytics for the same campaign.
- **Recovery:** complete the separate-database restore check in `docs/runbooks/reliable-messaging.md`; save the backup timestamp and restore evidence.
- **Deployment:** `docker compose up --build -d` starts PostgreSQL, Redis, migration, API, and worker. Verify API readiness and worker logs before enabling provider traffic.

Run the webhook burst check against a local stack only. It signs 1,000 PII-free duplicate webhook requests by default:

```powershell
$env:WHATSAPP_APP_SECRET = "<local webhook app secret>"
npm run test:load:webhook
```

Tune `WEBHOOK_BURST_COUNT`, `WEBHOOK_BURST_CONCURRENCY`, and `WEBHOOK_BURST_MAX_P95_MS` for the target host. The script rejects non-loopback URLs and verifies duplicate acknowledgments and its P95 threshold.

Record outstanding gaps as release blockers. Current product scope does not provide a template catalog or runtime integration-management screen; those mutations need audit events when those workflows are introduced. Do not treat their absence as evidence that the workflows passed audit review.
