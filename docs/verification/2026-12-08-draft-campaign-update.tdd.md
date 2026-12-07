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

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
