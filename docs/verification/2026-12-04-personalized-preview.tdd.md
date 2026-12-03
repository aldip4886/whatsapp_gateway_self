# Personalized preview TDD evidence

Source: issue #5 preview acceptance criterion.

| Guarantee | Test target | Result |
| --- | --- | --- |
| Declared variables are substituted | `tests/campaigns/message-preview.test.ts` | PASS |
| Missing placeholders remain visible and are reported once | `tests/campaigns/message-preview.test.ts` | PASS |
| API validates bounded body and string variables before preview | `tests/api/router.test.ts` | PASS |

RED: `npm test -- --run tests/campaigns/message-preview.test.ts` failed because the renderer did not exist. API RED returned HTTP 404 for `POST /api/v1/campaigns/preview`.

GREEN: `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/campaigns/message-preview.test.ts` passed 17 tests.

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
