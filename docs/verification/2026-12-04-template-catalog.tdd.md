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

Coverage: no coverage script is configured. Full-suite and release checks are recorded in the final handoff after execution.
