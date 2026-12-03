# Handoff

## Current status

- Issue #3 contact import, consent suppression, contact search, and HTTP APIs are implemented on `feat/contact-import-consent`.
- Branch includes an initial Next.js admin UI for contact import preview and commit.
- The branch contains Tasks 1–8 from `docs/superpowers/plans/2026-12-02-contact-import-consent.md`.

## Implementation notes

- Import accepts CSV/XLSX, normalizes E.164 numbers, previews row outcomes, rejects formulas, and uses the first visible XLSX sheet.
- Imports preserve consent history, recheck suppression at dispatch, and restore an explicitly re-imported soft-deleted contact.
- Preview and commit routes require `contact:write`; list requires `contact:read`.
- Commit claims and persists a preview in one database transaction. Preview and commit both write audit events.
- Public routes: preview `POST /api/v1/contacts/import/previews`, commit `POST /api/v1/contacts/import/previews/:id/commit`, list `GET /api/v1/contacts`, delete `DELETE /api/v1/contacts/:id`.

## Validation

- `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_gateway npm run db:validate`
- `npm run db:generate`
- `npm run typecheck`
- `npm test` — 35 files, 102 tests pass.
- `docker compose config --quiet` passes with a temporary ignored `.env` copied from `.env.example`.

## Before merge

- `cd apps/web; npm run build` passes.
- Rebase `feat/contact-import-consent` onto current `main`.
- Re-run the validation commands above after rebase.
- Apply migration `0008_contact_imports` only through the coordinated deployment process.

## Next work

- Configure a same-origin `/api/v1` proxy for `apps/web` deployment.
