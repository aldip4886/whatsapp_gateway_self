# Campaign scheduling TDD evidence

Source: issue #5 campaign planning acceptance criteria.

## Guarantees

| Guarantee | Test target | Result |
| --- | --- | --- |
| A campaign manager can schedule a draft at a future timestamp | `tests/campaigns/campaign-controls.test.ts` | PASS |
| Scheduling writes an audit event | `tests/campaigns/campaign-controls.test.ts` | PASS |
| The API accepts a valid ISO timestamp and forwards it as a `Date` | `tests/api/router.test.ts` | PASS |

RED: `npm test -- --run tests/campaigns/campaign-controls.test.ts` failed because `scheduleAuthorized` did not exist. The API RED returned HTTP 404 for `POST /api/v1/campaigns/:id/schedule`.

GREEN: `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/campaigns/campaign-controls.test.ts tests/campaigns/campaign-service.test.ts` passed 22 tests.

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
