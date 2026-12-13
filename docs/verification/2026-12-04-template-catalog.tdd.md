# Template catalog TDD evidence

Source: user-directed continuation of issue #4. No separate plan was used.

## Journeys

1. A campaign manager can record provider template metadata and a change audit.
2. Dispatch accepts only an approved template with the exact declared variables.
3. Meta payloads use the catalog-selected template language.

## Evidence

| Guarantee | Test target | Result |
| --- | --- | --- |
| Approved templates with exact variables pass validation | `tests/templates/template-catalog.test.ts` | PASS |
| Pending templates and mismatched variables fail before dispatch | `tests/templates/template-catalog.test.ts`, `tests/campaigns/campaign-preflight.test.ts` | PASS |
| Meta template sends retain the normalized language | `tests/whatsapp/meta-cloud-api.test.ts` | PASS |
| Authorized catalog updates are routed and audited | `tests/templates/template-catalog.test.ts`, `tests/api/router.test.ts` | PASS |

RED evidence: `npm test -- --run tests/templates/template-catalog.test.ts tests/whatsapp/meta-cloud-api.test.ts` failed because the catalog module was absent and the adapter forced `en_US`. The later catalog-management RED failed because `upsertAuthorized` was undefined; the API RED returned HTTP 404.

GREEN evidence: `npm run typecheck` passed. Focused test runs passed with 20 tests for preflight/provider behavior and 18 tests for catalog/API/RBAC behavior.

Media and authoring evidence: the media adapter RED reproduced an unsupported `media` message, and the authoring/API RED checks reproduced text-only campaign validation. The GREEN command `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/campaigns/campaign-authoring.test.ts tests/templates/template-catalog.test.ts tests/campaigns/campaign-preflight.test.ts` passed 25 tests. It proves catalog-validated template drafts and HTTPS image/document/video drafts cross the API boundary without raw provider payloads.

## 2026-12-13: language-keyed catalog and provider synchronization

| Guarantee | Test target | Result |
| --- | --- | --- |
| Dispatch validation looks up the template variant for the campaign language | `tests/templates/template-catalog.test.ts`, `tests/campaigns/campaign-authoring.test.ts`, `tests/campaigns/campaign-preflight.test.ts` | PASS |
| Repository lookups, upserts, and listing use the `(organization, name, language)` key | `tests/templates/prisma-template-repository.test.ts` | PASS |
| Meta listing sends a bearer token, pages only through Graph API URLs, maps statuses, extracts positional body variables, and skips unsupported templates with reasons | `tests/whatsapp/meta-template-source.test.ts` | PASS |
| Sync requires `template:write`, creates and updates only changed variants, pauses vanished sendable entries, and audits a summary | `tests/templates/template-sync.test.ts` | PASS |
| `POST /api/v1/templates/sync` and `WHATSAPP_BUSINESS_ACCOUNT_ID` configuration | `tests/api/router.test.ts`, `tests/platform/config.test.ts` | PASS |

Language key RED: five tests failed because lookups ignored language and the repository used the two-column key. GREEN: `npm run typecheck; npm test` passed 168 tests.

Sync RED: the template-source and synchronizer modules were absent, the repository had no `list`, the route returned HTTP 404, and the config ignored the account ID. GREEN: `npm run typecheck; npm test` passed 186 tests in 51 files.

Not verified: migrations `0014` and `0015` were not applied to a live PostgreSQL instance because Docker was unavailable. The sync was not exercised against the live Meta API.

## 2026-12-13: catalog listing and web page

| Guarantee | Test target | Result |
| --- | --- | --- |
| `listAuthorized` requires `template:read` and scopes to the caller organization; `GET /api/v1/templates` routes to it | `tests/templates/template-catalog.test.ts`, `tests/api/router.test.ts` | PASS |
| Web client lists and syncs with same-origin credentials and surfaces API or fallback errors | `tests/web/template-catalog-api.test.ts` | PASS |
| Sync summary text and status labels | `tests/web/template-sync-summary.test.ts` | PASS |

RED: the catalog and route had no listing, and the web modules did not exist. GREEN: `npm run typecheck; npm test` passed 200 tests in 53 files. `cd apps/web; npm run build` passed and prerendered `/templates`.

Not verified: the page was not exercised in a browser against a running API.

## 2026-12-13: named, header, and button parameters

| Guarantee | Test target | Result |
| --- | --- | --- |
| Adapter orders positional values numerically, keeps legacy names positional, sends `parameter_name` for named templates, maps header text, media header links, and URL buttons, and omits empty components | `tests/whatsapp/meta-cloud-api.test.ts` | PASS |
| Sync maps named, header, media header, and URL button variables to component keys, and still skips OTP buttons, location headers, invalid names, and gaps | `tests/whatsapp/meta-template-source.test.ts` | PASS |
| Parameter format is stored, compared during sync (absent = positional), copied onto campaign messages, and checked in preflight | `tests/templates/prisma-template-repository.test.ts`, `tests/templates/template-sync.test.ts`, `tests/campaigns/campaign-authoring.test.ts`, `tests/campaigns/campaign-preflight.test.ts` | PASS |
| Media header values must be HTTPS URLs | `tests/templates/template-catalog.test.ts` | PASS |

RED: 12 tests failed (the numeric-ordering test already passed because JavaScript orders integer-like keys). GREEN: `npm run typecheck; npm test` passed 213 tests in 53 files.

Not verified: migration `0017_template_parameter_format` on a live database, and sends against the live Meta API.

Coverage: no coverage script is configured. Full-suite and release checks are recorded in the final handoff after execution.
