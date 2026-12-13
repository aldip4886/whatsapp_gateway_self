# Personalized preview TDD evidence

Source: issue #5 preview acceptance criterion.

| Guarantee | Test target | Result |
| --- | --- | --- |
| Declared variables are substituted | `tests/templates/template-preview.test.ts` | PASS |
| Missing placeholders remain visible and are reported once | `tests/templates/template-preview.test.ts` | PASS |
| API validates bounded body and string variables before preview | `tests/api/router.test.ts` | PASS |

RED: `npm test -- --run tests/templates/template-preview.test.ts` failed because the renderer did not exist. API RED returned HTTP 404 for `POST /api/v1/campaigns/preview`.

GREEN: `npm run typecheck; npm test -- --run tests/api/router.test.ts tests/templates/template-preview.test.ts` passed 17 tests.

## 2026-12-13: catalog template body preview

The renderer moved from `src/modules/campaigns/application/message-preview.ts` to `src/modules/templates/application/template-preview.ts` (with its test), so the templates module no longer imports from campaigns.

| Guarantee | Test target | Result |
| --- | --- | --- |
| Positional `{{1}}` placeholders render and report missing values | `tests/templates/template-preview.test.ts` | PASS |
| Meta sync captures BODY text, and a body-only change updates the variant | `tests/whatsapp/meta-template-source.test.ts`, `tests/templates/template-sync.test.ts` | PASS |
| Body is stored on the template and in its `TemplateChange` snapshot | `tests/templates/prisma-template-repository.test.ts` | PASS |
| Catalog preview requires `template:read`, uses the selected language, and fails for missing templates or missing bodies | `tests/templates/template-catalog.test.ts` | PASS |
| Preview route accepts `templateId` + `language`; the template `PUT` route accepts `body` | `tests/api/router.test.ts` | PASS |

RED: 8 tests failed. The renderer ignored `{{1}}`, sync and repository dropped body text, `previewAuthorized` did not exist, and the routes ignored the new fields. GREEN: `npm run typecheck; npm test` passed 192 tests in 51 files.

Not verified: migration `0016_template_body` was not applied to a live PostgreSQL instance (Docker unavailable).

Coverage: no coverage script is configured. Full-suite evidence is recorded after release validation.
