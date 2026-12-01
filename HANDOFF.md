# Handoff

## Current status

- Completed GitHub issue #2: platform foundation authentication and RBAC.
- Added durable, cookie-based admin-session authentication alongside existing Bearer API keys for machine integrations.
- Added explicit organization, WhatsApp Business Account (WABA), and sender records to the Prisma domain model.

## Implementation notes

- `RequestAuthenticatorChain` gives a `wgw_session` cookie precedence; requests without that cookie use the existing Bearer API-key authenticator.
- Session tokens are stored only as SHA-256 hashes. Expired or revoked sessions are rejected.
- Migration `0004_platform_auth_context` creates `Organization`, `WhatsAppBusinessAccount`, `Sender`, and `AdminSession` tables with referential constraints.
- Session records are provisioned by trusted administrative/auth flows; a user-management or login endpoint is not part of this ticket.

## Validation

- `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_gateway npm run db:validate`
- `npm run db:generate`
- `npm run typecheck`
- `npm test` (25 files, 61 tests)

## Post-rebase validation

- After rebasing onto `3a79918`, `prisma validate` and Prisma client generation pass.
- The combined branch currently has pre-existing failures from the newly fetched campaign-workflow changes: `npm run typecheck` reports adapter/provider contract mismatches, and `tests/platform/config.test.ts` expects the pre-existing config shape without `campaignApprovalThreshold`.
- These failures are outside the session-authentication commit and need resolution before the next release validation.

## Next work

- Continue with GitHub issue #3: contact import normalization and consent suppression.
- Before applying the new migration to a shared environment, ensure its schema migration process is coordinated with existing database deployments.
