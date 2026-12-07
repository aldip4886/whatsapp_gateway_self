# Contact group audience TDD evidence

Source: issue #5 campaign authoring audience and approval acceptance criteria.

| Guarantee | Test target | Result |
| --- | --- | --- |
| Group names normalize and require `contact:write` | `tests/contacts/group-service.test.ts` | PASS |
| Membership stays in the caller organization and is idempotent | `tests/contacts/prisma-group-repository.test.ts` | PASS |
| Membership writes an audit event | `tests/contacts/group-service.test.ts` | PASS |
| A group audience resolves active organization contacts before snapshot creation | `tests/campaigns/prisma-campaign-draft-repository.test.ts` | PASS |
| Campaign API accepts exactly one contact, tag, or group audience source | `tests/api/router.test.ts` | PASS |

RED: the group service and repository module imports initially failed. The group membership API returned HTTP 404. The group-audience campaign API returned HTTP 400. The audit RED recorded no event.

GREEN: `npm run typecheck; npm test -- --run tests/contacts/group-service.test.ts tests/contacts/prisma-group-repository.test.ts tests/api/router.test.ts tests/campaigns/campaign-authoring.test.ts tests/campaigns/prisma-campaign-draft-repository.test.ts` passed after the implementation.

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
