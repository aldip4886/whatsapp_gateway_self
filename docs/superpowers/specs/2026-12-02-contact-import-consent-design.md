# Contact Import and Consent Design

## Intent

Provide safe, reviewable contact import for campaign audiences. Operators need a preview before persistence, row-level validation errors, duplicate guidance, consent history, and suppression that cannot be bypassed by campaign membership.

## Goals

- Parse CSV and XLSX imports through one normalized row model.
- Support explicit column mapping for phone and optional name fields.
- Preview normalized rows, validation errors, duplicate candidates, and progress before persistence.
- Persist valid, non-duplicate contacts in bounded batches.
- Preserve every consent event with source, scope, and timestamp.
- Treat an opt-out as an authoritative suppression at campaign dispatch.
- Add search, filters, pagination, and soft deletion to the contact application boundary.

## Non-goals

- Browser upload UI, malware scanning, and asynchronous import jobs.
- Automatic duplicate merges. The import reports candidates and skips exact normalized-number duplicates.
- Tags, groups, segments, and XLSX formula evaluation.

## Approaches considered

1. A dedicated contact-import application service with parsing and repository interfaces. Chosen: it keeps preview, validation, duplicate detection, and persistence inside the contacts module while allowing CSV/XLSX adapters.
2. Add import behavior to `ContactService`. Rejected: preview, progress, and row-level errors make the service too broad.
3. Parse and persist in the API route. Rejected: it leaks contact rules into transport code and weakens tests.

## Design

`ContactImportService` accepts a mapped collection of rows. It normalizes each phone to E.164, validates the name, identifies exact duplicates within the file and in the organization, and returns a stable preview. Importing a preview persists only valid non-duplicates in fixed-size batches. The service reports imported, skipped, and error counts plus row-level errors.

CSV parsing is implemented locally without a dependency. XLSX is accepted through an adapter interface; the initial HTTP route accepts normalized JSON rows rather than binary upload. This preserves the service contract while file handling can arrive with upload validation and malware scanning.

Contact persistence gains search, cursor-free page/limit pagination, and soft deletion. Active-contact queries exclude deleted contacts. Existing creation remains idempotent by normalized number.

Consent history remains append-only. The eligibility policy considers the latest consent event for the organization, sender, and contact; no consent or an opt-out is ineligible. A later opt-in restores eligibility only for that sender and scope policy remains visible in history. Campaign dispatch already rechecks this policy immediately before queueing.

## Constraints and verification

- All import and contact mutations require `contact:write`.
- Every persisted import result records an audit event.
- Tests cover CSV mapping, normalization, malformed rows, in-file and persisted duplicates, consent eligibility, suppression precedence, paging, and soft deletion.
- Prisma migration adds contact display fields and deletion timestamp without destroying existing data.
