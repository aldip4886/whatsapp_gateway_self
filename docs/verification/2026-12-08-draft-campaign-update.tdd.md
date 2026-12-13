# Draft campaign update TDD evidence

Source: issue #5 criterion that campaigns can be created and edited in `DRAFT` state.

| Guarantee | Test target | Result |
| --- | --- | --- |
| Draft edits reuse sender, message, template, and audience validation | `tests/campaigns/campaign-authoring.test.ts` | PASS |
| An edit audits its changed draft and replacement snapshot | `tests/campaigns/campaign-authoring.test.ts` | PASS |
| Persistence checks organization ownership and `DRAFT` state before replacing recipients | `tests/campaigns/prisma-campaign-draft-repository.test.ts` | PASS |
| The campaign API accepts a complete replacement draft payload | `tests/api/router.test.ts` | PASS |

RED: `CampaignAuthoringService.updateDraft` and repository replacement did not exist. `PATCH /api/v1/campaigns/:id` returned HTTP 404.

GREEN: `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/campaigns/campaign-authoring.test.ts tests/campaigns/prisma-campaign-draft-repository.test.ts` passed 34 tests.

## 2026-12-13: draft editor UI and its read endpoints

| Guarantee | Test target | Result |
| --- | --- | --- |
| Draft create/update stores the audience selection `{ source, ids }` | `tests/campaigns/prisma-campaign-draft-repository.test.ts` | PASS |
| Campaign list/detail require `campaign:read`, scope to the organization, validate the state filter, cap the list at 100, and return `audience: null` for older rows | `tests/campaigns/campaign-queries.test.ts`, `tests/campaigns/prisma-campaign-query-repository.test.ts`, `tests/api/router.test.ts` | PASS |
| Tag and group listing require `contact:read` and scope to the organization | `tests/contacts/tag-service.test.ts`, `tests/contacts/group-service.test.ts`, `tests/contacts/prisma-tag-repository.test.ts`, `tests/contacts/prisma-group-repository.test.ts`, `tests/api/router.test.ts` | PASS |
| Draft form builds text/template/media payloads for one audience source, validates input, prefills from a stored draft, and labels variable keys | `tests/web/campaign-form.test.ts` | PASS |
| Segment form builds payloads with field rules and rejects phone values without `+` | `tests/web/segment-form.test.ts` | PASS |
| Web clients call the right routes with same-origin credentials and surface API errors | `tests/web/campaign-api.test.ts` | PASS |

RED: each slice's modules or routes were missing (HTTP 404 for the routes). GREEN: `npm run typecheck; npm test` passed 257 tests in 58 files. `cd apps/web; npm run build` passed and prerendered `/campaigns` and `/segments`.

Not verified: the pages were not exercised in a browser against a running API, and migration `0018_campaign_audience` was not applied to a live database.

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
