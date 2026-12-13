# Handoff

## Current status

- Contact import, consent suppression, contact search, and HTTP APIs are merged to `main`.
- `apps/web` includes an initial admin UI for contact import preview and commit.
- The contact-import plan is complete through Task 8: `docs/superpowers/plans/2026-12-02-contact-import-consent.md`.
- Issue #4 has a persisted template catalog, version history, audited management route, dispatch-time approval and variable validation, and language-aware Meta template payloads.

## Implementation notes

- Import accepts CSV/XLSX, normalizes E.164 numbers, previews row outcomes, rejects formulas, and uses the first visible XLSX sheet.
- Imports preserve consent history, recheck suppression at dispatch, and restore an explicitly re-imported soft-deleted contact.
- Preview and commit routes require `contact:write`; list requires `contact:read`.
- Commit claims and persists a preview in one database transaction. Preview and commit both write audit events.
- Public contact routes: preview `POST /api/v1/contacts/import/previews`, commit `POST /api/v1/contacts/import/previews/:id/commit`, list `GET /api/v1/contacts`, delete `DELETE /api/v1/contacts/:id`.
- Template route: `PUT /api/v1/templates/:providerTemplateId`; it requires `template:write`, writes a `TemplateChange` history row, and records `template.catalog.updated`.
- Campaign drafts accept text, catalog-validated templates, and HTTPS image/document/video media. The Meta adapter maps only normalized fields.
- `PATCH /api/v1/campaigns/:id` edits only an authorized `DRAFT` campaign. It revalidates the full message and audience, atomically replaces recipients, clears prior approval, and audits the new snapshot.
- `POST /api/v1/campaigns/:id/schedule` moves an authorized draft to `SCHEDULED`, stores `scheduledAt`, and audits the request. Delayed job execution remains in issue #6.
- `POST /api/v1/campaigns/preview` renders a template body from provided variables and reports unresolved placeholders without sending a message.
- `POST /api/v1/contacts/:id/tags` and `POST /api/v1/contacts/:id/groups` assign idempotent organization membership and audit it. Campaign drafts accept exactly one of `contactIds`, `tagIds`, `groupIds`, or `segmentIds`; each audience resolves active organization contacts before snapshot persistence.
- `POST /api/v1/segments` stores an audited, organization-scoped tag/group rule with `ANY` or `ALL` semantics. Campaign drafts also accept `segmentIds`; each saved segment resolves active organization contacts before snapshot persistence.
- `PATCH /api/v1/segments/:id` replaces a saved segment's complete rule set transactionally, after rechecking all referenced tags and groups within the authorized organization. It records `contact.segment.updated`.
- `GET /api/v1/segments` returns only saved segments in the authorized organization for campaign audience selection.
- Saved segments accept `fieldRules` on `name` (case-insensitive) or `phoneE164` with `EQUALS`, `STARTS_WITH`, or `CONTAINS`. They combine with tag and group rules under `ANY`/`ALL` (ADR 0001 amendment).

## Validation

- `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_gateway npm run db:validate`
- `npm run db:generate`
- `npm run typecheck`
- `npm test`
- `docker compose config --quiet` with temporary ignored `.env` copied from `.env.example`.

## Deployment notes

- `cd apps/web; npm run build` passes.
- Re-run validation after deploy preparation.
- Apply migrations `0008_contact_imports`, `0009_message_templates`, and `0010_campaign_schedule` only through the coordinated deployment process.
- Apply migration `0011_contact_tags` through the coordinated deployment process.
- Apply migration `0012_contact_groups` through the coordinated deployment process.
- Apply migration `0013_contact_segments` through the coordinated deployment process.
- Apply migration `0014_contact_segment_fields` through the coordinated deployment process.

## Next work

- Add authenticated template catalog UI and provider synchronization.
- Link preview bodies to synchronized provider template content.
- Add campaign DRAFT edit UI, including saved-segment field-rule authoring.
