# Local stack walkthrough — 2026-12-13

Ran the API, PostgreSQL 16, Redis 7 and the Next.js admin pages on one machine,
without Meta credentials, using `npm run db:seed:dev` data.

## Database

- The local database was at migration 0003. `npx prisma migrate deploy` applied
  0004–0018 without errors.
- `prisma migrate diff` (database → schema) reports two kinds of drift, neither
  blocking:
  - `ALTER COLUMN "id" DROP DEFAULT` on several tables: migrations give IDs a
    `gen_random_uuid()` database default that the schema does not declare.
    Prisma generates IDs itself, so the default is harmless.
  - `DROP INDEX "Campaign_state_scheduledAt_idx"`: created by migration 0010 but
    not declared in the schema. Listed in HANDOFF next work.

## Defects found and fixed (test first)

| Defect | Test | Fix |
| --- | --- | --- |
| `/health/ready` reported Redis failed; every BullMQ queue threw because `ioredis`, an optional peer of BullMQ 6, was not installed. Dispatch and webhook processing could not run. | `tests/queue/bullmq-redis-client.test.ts` | `ioredis` added to dependencies (7aeed65) |
| Template sync without Meta settings answered a bare 404 "Not found". | router test: 503 with the missing settings named | 17ad6ec |
| After a draft reload, template variable fields came back in JSON key order (body before header). | `orderedVariableKeys` follows catalog order | 17ad6ec |
| A preview stayed on screen after a variable changed, showing stale text. | checked in the browser | preview clears on edit (17ad6ec) |
| A POSITIONAL catalog entry could carry named variables, which Meta cannot fill. | catalog tests at write and dispatch | 17ad6ec |

## Browser checks (Chrome DevTools, isolated profile)

- `/templates` lists the four seeded templates with language, status, variables
  and body; sync shows the 503 message.
- `/segments`: a phone rule without `+` is rejected in the form; the segment
  "VIP Jakarta" (ALL, tag VIP, phone starts with `+6221`) saves and is listed.
- `/campaigns`: a template draft on `store_promo` with the segment audience
  snapshots 2 recipients (Budi, Andi). The preview flags a missing variable,
  then renders. Editing the audience to group Bandung replaces the snapshot
  with Dewi and Rudi; the audit log records `campaign.draft.updated` and
  `campaign.audience.snapshotted`.
- No console errors or warnings.

## Checks

`npm run typecheck`, `npm test` (59 files, 263 tests), and `tsc --noEmit` in
`apps/web` pass.

## Follow-up fixes (same day)

| Finding | Fix |
| --- | --- |
| Schema drift: undeclared `Campaign_state_scheduledAt_idx` and seven undeclared ID defaults | Index declared; migration `0019_align_id_defaults`; `npm run db:drift` exits 0 on the local and a fresh database (a6799aa) |
| Draft form asked for a sender UUID | `GET /api/v1/senders` and a sender dropdown that preselects the only active sender; checked in the browser (8d1496f) |
| No way to register a real Meta number | `npm run sender:register` confirms the number with Meta before writing (f03cf57). Checked on the local database: rerun reuses the sender, another organization is refused, and a fake token stops with Meta's 401 message without writing. |

`npm test`: 62 files, 277 tests pass.
