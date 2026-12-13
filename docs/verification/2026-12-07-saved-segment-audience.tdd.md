# Saved segment audience TDD evidence

Source: issue #5 saved/filter-based campaign audience acceptance criterion.

## Journeys

1. A campaign manager creates an organization-scoped saved segment from tag and group rules.
2. A campaign manager targets a saved segment and receives an immutable recipient snapshot.

| Guarantee | Test target | Result |
| --- | --- | --- |
| Segment names normalize, require `contact:write`, and audit creation | `tests/contacts/segment-service.test.ts` | PASS |
| Referenced tags and groups must belong to the caller organization before persistence | `tests/contacts/prisma-segment-repository.test.ts` | PASS |
| Segment creation is available through the authorized HTTP API | `tests/api/router.test.ts` | PASS |
| Segment selector lists only the authorized organization | `tests/contacts/segment-service.test.ts`, `tests/api/router.test.ts` | PASS |
| Segment updates replace all rules within an authorized transaction and write an audit event | `tests/contacts/segment-service.test.ts`, `tests/contacts/prisma-segment-repository.test.ts`, `tests/api/router.test.ts` | PASS |
| Contact-field rules (`name`, `phoneE164`; `EQUALS`, `STARTS_WITH`, `CONTAINS`) normalize, validate, persist, and resolve against active contacts | `tests/contacts/segment-service.test.ts`, `tests/contacts/prisma-segment-repository.test.ts`, `tests/campaigns/prisma-campaign-draft-repository.test.ts`, `tests/api/router.test.ts` | PASS |
| A segment with `ALL` rules resolves active contacts before snapshot creation | `tests/campaigns/prisma-campaign-draft-repository.test.ts` | PASS |
| Campaign API accepts exactly one saved segment audience source | `tests/campaigns/campaign-authoring.test.ts`, `tests/api/router.test.ts` | PASS |

RED: the segment service and repository module imports initially failed. The segment API returned HTTP 404. Campaign authoring rejected `segmentIds`; campaign persistence sent them to the empty direct-contact resolver; the campaign API returned HTTP 400.

GREEN: `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/campaigns/campaign-authoring.test.ts tests/campaigns/prisma-campaign-draft-repository.test.ts tests/contacts/segment-service.test.ts tests/contacts/prisma-segment-repository.test.ts` passed 33 tests.

Segment update RED: `update` and `replace` did not exist, and `PATCH /api/v1/segments/:id` returned HTTP 404. Segment update GREEN: `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/contacts/segment-service.test.ts tests/contacts/prisma-segment-repository.test.ts` passed 27 tests.

Segment list RED: `SegmentService.list` and `GET /api/v1/segments` did not exist. Segment list GREEN: `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/contacts/segment-service.test.ts` passed 28 tests.

Contact-field rule RED: segment service, repository, and campaign resolver ignored `fieldRules`; validation did not reject unknown fields, operators, blank values, non-digit phone values, duplicates, or more than 20 rules; the API accepted malformed rules. 12 tests failed. Contact-field rule GREEN: `npm run typecheck; npm test` passed 164 tests in 48 files.

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
