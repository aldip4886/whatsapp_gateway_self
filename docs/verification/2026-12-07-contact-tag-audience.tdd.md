# Contact tag audience TDD evidence

Source: issue #5 tag-audience acceptance criterion.

| Guarantee | Test target | Result |
| --- | --- | --- |
| Tag names normalize and require `contact:write` | `tests/contacts/tag-service.test.ts` | PASS |
| Assignment stays in the caller organization and is idempotent | `tests/contacts/prisma-tag-repository.test.ts` | PASS |
| Assignment writes an audit event | `tests/contacts/tag-service.test.ts` | PASS |
| A tag audience resolves active organization contacts before snapshot creation | `tests/campaigns/prisma-campaign-draft-repository.test.ts` | PASS |
| Campaign API accepts exactly one audience source | `tests/api/router.test.ts` | PASS |

RED: tag service and persistence module imports initially failed; tag audience authoring rejected an empty direct-contact list; tag API and tag-audience campaign API both returned HTTP 404/400. The audit RED recorded no event.

GREEN: `npm run typecheck; npm test -- --run tests/contacts/tag-service.test.ts tests/api/router.test.ts tests/campaigns/campaign-authoring.test.ts tests/campaigns/prisma-campaign-draft-repository.test.ts` passed 25 tests.

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
