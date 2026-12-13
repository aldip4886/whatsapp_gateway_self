# ADR 0003: Key the template catalog by name and language, and mirror it from Meta

## Status

Accepted on 2026-12-13.

## Context

Meta identifies a message template by its name and language: one name can exist in several languages, each with its own approval status. The catalog was unique per `(organizationId, providerTemplateId)` with a single language, and dispatch sends `providerTemplateId` as the Meta template name. Synchronizing from Meta could not represent multi-language templates under that key.

## Decision

The catalog key is `(organizationId, providerTemplateId, language)` (migration `0015_template_language_key`). `providerTemplateId` stays the Meta template name. Dispatch validation looks up the variant for the campaign message's language.

`POST /api/v1/templates/sync` (`template:write`) mirrors the WhatsApp Business Account templates into the catalog:

- The Meta adapter pages through `/{waba-id}/message_templates`, follows only `graph.facebook.com` paging URLs, and returns provider-neutral templates. Raw payloads stay in the adapter.
- Status mapping: `APPROVED` → `APPROVED`; `PENDING` and `IN_APPEAL` → `PENDING`; `REJECTED` → `REJECTED`; every other status, including statuses Meta adds later, → `PAUSED`, which blocks dispatch.
- Templates the dispatch adapter cannot fill are skipped and reported, not stored: named parameters, media headers, header variables, and buttons that need send-time parameters. Body variables must be positional `{{1}}`…`{{n}}` without gaps, and are stored as `"1"`…`"n"`.
- Changed or new variants are written through the versioned upsert, so each writes a `TemplateChange` row. Identical variants are not rewritten.
- Sendable catalog entries (`APPROVED`, `PENDING`) that no longer exist at Meta are set to `PAUSED`. The next sync restores them if they reappear.
- The run records one `template.catalog.synced` audit event with counts.

Synchronization runs inside the request because it is operator-triggered and bounded (at most 50 pages of 100 templates).

## Consequences

Every language variant of a template can be targeted by campaigns. Manually entered catalog rows that Meta does not know are paused on the next sync, because Meta would reject them at send time. Named parameters and header or button parameters need send-path support before their templates can be synchronized. If template counts grow or sync must be scheduled, move it to a durable background job.
