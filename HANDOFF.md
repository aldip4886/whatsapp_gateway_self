# Handoff

## Current status

- Contact import, consent suppression, contact search, and HTTP APIs are merged to `main`.
- `apps/web` includes an initial admin UI for contact import preview and commit, `/templates` for the template catalog with a Meta sync button, `/campaigns` for every campaign, `/campaigns/:id` for sending, scheduling, approving, pausing, cancelling and the delivery report, `/campaigns/editor` for creating and editing DRAFT campaigns, `/participants` for participant lists, and `/segments` for saved segments with field rules.
- The contact-import plan is complete through Task 8: `docs/superpowers/plans/2026-12-02-contact-import-consent.md`.
- Issue #4 has a persisted template catalog, version history, audited management route, dispatch-time approval and variable validation, and language-aware Meta template payloads.

## Implementation notes

- Import accepts CSV/XLSX, normalizes E.164 numbers, previews row outcomes, rejects formulas, and uses the first visible XLSX sheet.
- Imports preserve consent history, recheck suppression at dispatch, and restore an explicitly re-imported soft-deleted contact.
- Preview and commit routes require `contact:write`; list requires `contact:read`.
- Commit claims and persists a preview in one database transaction. Preview and commit both write audit events.
- Public contact routes: preview `POST /api/v1/contacts/import/previews`, commit `POST /api/v1/contacts/import/previews/:id/commit`, list `GET /api/v1/contacts`, delete `DELETE /api/v1/contacts/:id`.
- Template route: `PUT /api/v1/templates/:providerTemplateId`; it requires `template:write`, writes a `TemplateChange` history row, and records `template.catalog.updated`.
- Campaign drafts accept text, catalog-validated templates, and HTTPS image/document/video media. The Meta adapter maps only normalized fields.
- `PATCH /api/v1/campaigns/:id` edits only an authorized `DRAFT` campaign. It revalidates the full message and audience, atomically replaces recipients, clears prior approval, and audits the new snapshot.
- `POST /api/v1/campaigns/:id/schedule` moves an authorized draft to `SCHEDULED`, stores `scheduledAt`, and audits the request. The worker checks every 15 seconds and starts due campaigns (issue #13): one worker claims each campaign, a start interrupted for 5 minutes is finished by the next check, and a failed preflight sets `FAILED` with `failureReason`.
- Preflight needs at least one eligible recipient; dispatch skips and counts the others. Resuming a campaign that was paused before its start finished returns it to `SCHEDULED`, and it starts at once if its time has passed. "Send now" sets `scheduledAt` to the start time, so the same recovery covers it.
- `POST /api/v1/campaigns/preview` renders a template body from provided variables and reports unresolved placeholders without sending a message.
- A template variable is a fixed string or `{ "field": "name", "fallback"?: string }` (issue #12), allowed in body and header text. Values are resolved when the draft is saved and frozen in `CampaignRecipient.variables` (migration 0022); saving is refused while a contact has neither a name nor a fallback. Dispatch merges them per recipient.
- `POST /api/v1/campaigns/preview/recipients` (`campaign:write` and `contact:read`) renders a template for up to three contacts of an audience and counts those without a value. The draft form uses it.
- Participant lists (issue #25): `/participants` uploads an XLSX or CSV list and `/api/v1/participant-lists` previews (stores nothing), creates, lists and deletes it. A campaign can use one list as its audience (`listIds`), and template variables can use its columns (`{ "field": "column", "column": "..." }`). Values belong to the list, not the contact, and campaigns keep their own copy.
- List numbers written as `08…`, `8…` or `628…` become `+62…` and are marked in the preview; other numbers without `+` are reported. Consent is recorded only for participants who state it and have no consent history for the sender; "Tidak" leaves the participant out. The first of two rows with the same number is used, and the preview says when the details differ.
- The shared file decoder keeps all digits of numeric cells, writes Excel dates in Indonesian, and reads semicolon CSV. Import `xlsx` through its default export: under Node the namespace import lacks `SSF`, which Vitest does not show.
- `GET /api/v1/campaigns/:id` also returns `needsApproval` and `actions`: what the caller may do in the current state (issue #14). The campaign page shows only those, so state and permission rules stay on the server.
- Campaign metrics separate `suppressed` (no consent or opted out, at the start or at send time) from `failed`, and add `cancelled`, `pending` and `failureReasons`. Recipients without consent no longer count as failed.
- `POST /api/v1/contacts/:id/tags` and `POST /api/v1/contacts/:id/groups` assign idempotent organization membership and audit it. Campaign drafts accept exactly one of `contactIds`, `tagIds`, `groupIds`, or `segmentIds`; each audience resolves active organization contacts before snapshot persistence.
- `POST /api/v1/segments` stores an audited, organization-scoped tag/group rule with `ANY` or `ALL` semantics. Campaign drafts also accept `segmentIds`; each saved segment resolves active organization contacts before snapshot persistence.
- `PATCH /api/v1/segments/:id` replaces a saved segment's complete rule set transactionally, after rechecking all referenced tags and groups within the authorized organization. It records `contact.segment.updated`.
- `GET /api/v1/segments` returns only saved segments in the authorized organization for campaign audience selection.
- The template catalog is unique per `(organization, providerTemplateId, language)`; dispatch validation uses the campaign message language.
- `POST /api/v1/templates/sync` (`template:write`) mirrors Meta templates into the catalog when `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_BUSINESS_ACCOUNT_ID` are set. It skips OTP/copy-code/flow buttons and location headers, and pauses vanished sendable entries (ADR 0003).
- Template variable keys are component-scoped (`1`/`first_name`, `header.x`, `header.image|video|document`, `button.<index>`). `parameterFormat` lives on the catalog and is copied onto campaign messages; preflight rejects drift (ADR 0003 amendment).
- Synchronized templates store Meta BODY text (`MessageTemplate.body`). `POST /api/v1/campaigns/preview` with `templateId` + `language` renders that stored body; the free-text `body` form still works.
- Campaign drafts store their audience selection (`Campaign.audience`, migration 0018). `GET /api/v1/campaigns[?state=]`, `GET /api/v1/campaigns/:id`, `GET /api/v1/tags`, and `GET /api/v1/groups` back the editor pages.
- Account-level webhooks (`account_update`, `account_review_update`, `phone_number_quality_update`) are stored per registered WABA in `WhatsAppAccountEvent` (migration 0020), idempotent per webhook event and position; a WABA the gateway does not know is logged as `webhook_account_event_unmatched`. `GET /api/v1/operations/account-events[?limit=]` (`operations:read`, default 20, max 100) lists them newest first, and the admin layout shows restrictions, violations, disables, rejected reviews and quality drops from the last 30 days as a banner.
- Opt-outs from WhatsApp (issue #16): a message or button that is exactly STOP, BERHENTI or UNSUBSCRIBE, or Meta's `user_preferences` `stop`, records `OPTED_OUT` once (`Consent.providerEventId`, migration 0024). Unknown numbers become contacts so the opt-out survives a later upload. `resume` is only audited as `consent.resume-requested`. Requests that cannot be matched are logged as `webhook_opt_out_unmatched`.
- Conversations (issue #15, migration 0025): the webhook worker stores every customer message once per provider message ID in `ConversationMessage`, one `Conversation` per contact and sender. `GET /api/v1/conversations[?page=&limit=]` and `GET /api/v1/conversations/:id[?before=&limit=]` need `conversation:read` (ADMIN, SUPER_ADMIN and AGENT).
- A conversation starts with the customer's first message. Campaign messages are not copied: the thread reads them from `MessageSendOutcome`, so their status is current. Template text is rendered with the catalog's present body.
- A sender with only a business-scoped user ID gets a conversation without a contact. Once the number is known, it is linked or merged, and an earlier STOP is recorded with the time it was sent. Media messages keep Meta's media ID, type and file name; the file itself is not downloaded. Unsupported types are placeholders.
- `MESSAGE_RETENTION_DAYS` (default 365, 8 to 3650): the worker deletes older messages every hour, removes conversations left empty, and empties the `payload` of older `WebhookEvent` rows, which hold the same text. The period still needs legal review.
- Team accounts (issue #17, ADR 0004, migration 0026): members sign in with Google at `/login`; `docs/runbooks/team-sign-in.md` has the setup. `GET /api/v1/auth/google/start` and `/callback` run the code flow with PKCE, a single-use `SignInAttempt` and a cookie that ties it to the browser, then issue a 12-hour `wgw_session`. Without the three `GOOGLE_*` variables only `/dev-login` and API keys work.
- `/team` and `/api/v1/team` (`admin:write`) invite, change roles and deactivate. Team changes are serialized per organization, so one administrator who has signed in always remains. A role change rewrites open sessions; deactivation revokes them. `npm run admin:create` makes the first administrator.
- `GET /api/v1/auth/session` returns the member, roles and permissions; the navigation shows only usable pages and sends visitors without a session to `/login`. AGENT has `conversation:*` only and starts at `/inbox`.
- Inbox (issue #18, migration 0027): `/inbox` lists conversations with `?query=` search and an unread count shared by the team, and polls (list 10 s, thread 5 s, paused in a hidden tab). `POST /api/v1/conversations/:id/read` takes the `inboundCount` that was shown, so a message arriving meanwhile stays unread.
- Replies: `POST /api/v1/conversations/:id/replies` (`conversation:write`) takes a client-chosen UUID `key` and a text or template message; the same key never creates a second reply. `ReplyPolicy` decides in the API and again in the worker: free text only within 24 hours of the customer's last message, templates respect opt-outs, marketing templates need consent. Refusals return 409 with a `code`. `GET /api/v1/reply-templates` lists approved templates for agents.
- The `conversation-replies` queue carries only reply IDs. The worker claims a reply once; rate limits are retried, and a lost connection or 5xx becomes `UNKNOWN` and is never sent again by itself. Every 30 seconds the worker requeues lost replies and settles interrupted ones; a reply older than an hour is not sent (`EXPIRED`). Delivery webhooks find replies by the callback data `reply:<id>`.
- Assignment (issue #19, migration 0028): `Conversation.assigneeId` (a `TeamMember`), `resolvedAt` and `waitingSince` (the oldest customer message no reply has followed). `POST /api/v1/conversations/:id/assignment` (`conversation:assign`) takes `assigneeId` and `expectedAssigneeId`, both a member ID or null; it applies only while the expected owner is still the owner, otherwise 409 `ASSIGNMENT_CHANGED` with the current `assignee`. Only active ADMIN and AGENT members can own conversations (`GET /api/v1/conversation-assignees`). `POST /api/v1/conversations/:id/status` (`conversation:write`) takes `OPEN` or `RESOLVED`. `GET /api/v1/conversations?view=` takes `all`, `unassigned`, `mine`, `waiting` or `resolved`; open views leave out resolved conversations.
- A customer message (not a WhatsApp notice) reopens a resolved conversation and keeps its owner, unless the owner was deactivated. An agent's first reply takes an unassigned conversation (a reply does not reopen a resolved one). Deactivating a member, or giving them a role without `conversation:write`, unassigns their open conversations. Merging an anonymous conversation into the contact's keeps its owner when the target has none. Changes are audited as `conversation.assignment.changed` and `conversation.status.changed`; `actorId` is null for changes the gateway makes by itself. Lock order: team member (`FOR SHARE`) before conversation, like deactivation.
- Labels, notes and contact panel (issue #20, migration 0029): labels are the contact's tags, so labelling a conversation also puts the contact in tag-based audiences and segments. `POST /api/v1/conversations/:id/labels` (`{ name }`, normalized like tags; an existing tag keeps its name) and `DELETE /api/v1/conversations/:id/labels/:tagId` need `conversation:write` and work only once the conversation has a contact; removing never deletes the tag. `GET /api/v1/conversation-labels` and `GET /api/v1/conversations?label=<tagId>` (`conversation:read`) back the inbox filter, and every summary carries `labels`. Changes are audited as `conversation.label.added`/`removed`, only when something changed.
- Internal notes live in `ConversationNote`, a table the reply queue and worker never read: `POST /api/v1/conversations/:id/notes` (`{ text }`, up to 2,000 characters, `conversation:write`) stores one and audits `conversation.note.added` without the text. The thread returns notes as `direction: "NOTE"` with author and time; they do not change the list preview or `waitingSince`. Notes expire with `MESSAGE_RETENTION_DAYS`.
- `GET /api/v1/conversations/:id/contact` (`conversation:read`) returns the panel: contact name and number, labels, the latest consent for the conversation's sender (read only; consent still needs `contact:write`, which AGENT lacks) and the ten newest campaigns that included the contact with their send status. `/inbox` shows it beside the thread, with a note box under the reply box and a label filter above the list.
- Web interface (issue #27): one stylesheet `apps/web/app/globals.css` and a sidebar (`main-navigation.tsx`) for every page. `/` is now the dashboard (`analytics:read`: campaign totals over 90 days, queue health, account events, waiting and unassigned conversations); the contact import moved to `/import`; `/contacts` lists contacts. Demo data: `npm run db:seed:demo` on a separate local database, see `docs/demo/README.md`.
- `MetaCloudApiError.providerCode` holds Meta's error code; codes 4, 80007, 130429 and 131056 count as rate limits for campaigns too.
- Saved segments accept `fieldRules` on `name` (case-insensitive) or `phoneE164` with `EQUALS`, `STARTS_WITH`, or `CONTAINS`. They combine with tag and group rules under `ANY`/`ALL` (ADR 0001 amendment).

## Live Meta setup (2026-12-13)

- Credentials, webhook (ngrok) and sender are set up locally; `docs/runbooks/meta-credentials-setup.md` records every step, including running the API and worker with `node --env-file=.env`.
- Registered sender `9795d016-e2c3-418e-9e2f-62a0110e635f` (Meta test number "Test Number"); the seed "Dev Sender" is deactivated. The app is subscribed to the WABA, so status webhooks reach `WebhookEvent`.
- Send 1 (`hello_world`) was accepted by Meta (`SENT`, wamid stored). Sends 2 and 3 came back `failed` with `131031 Business Account locked`.
- Meta account health: payment method (141006) and business profile (131000) are fixed; the WABA is `AVAILABLE`, the business is `LIMITED` by pending business verification (141010). Live sends stay blocked until verification passes. Run the health check in the runbook's "Masalah umum" before any further live send.
- BullMQ 6 rejects custom job IDs containing `:`; dispatch and webhook job IDs are now percent-encoded (`bullMqJobId`). Idempotency keys themselves are unchanged.

## Validation

- `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/whatsapp_gateway npm run db:validate`
- `npm run db:generate`
- `npm run typecheck`
- `npm test`
- Optional PostgreSQL tests: create and migrate a disposable database, then run `npm test` with `TEST_DATABASE_URL` set. The tests delete its campaigns and old messages.
- `docker compose config --quiet` with temporary ignored `.env` copied from `.env.example`.

## Deployment notes

- `cd apps/web; npm run build` passes. `next.config.ts` maps `.js` import specifiers to `.ts` sources so shared lib files satisfy both the root NodeNext typecheck and the web bundle.
- Re-run validation after deploy preparation.
- Apply migrations `0008_contact_imports`, `0009_message_templates`, and `0010_campaign_schedule` only through the coordinated deployment process.
- Apply migration `0011_contact_tags` through the coordinated deployment process.
- Apply migration `0012_contact_groups` through the coordinated deployment process.
- Apply migration `0013_contact_segments` through the coordinated deployment process.
- Apply migrations `0014_contact_segment_fields`, `0015_template_language_key`, `0016_template_body`, `0017_template_parameter_format`, and `0018_campaign_audience` through the coordinated deployment process. Neither was applied to a live database in development (Docker unavailable); verify them in staging first.
- Apply migration `0019_align_id_defaults` (drops ID defaults the schema no longer declares); `npm run db:drift` must exit 0 afterwards.
- Apply migration `0020_whatsapp_account_events` through the coordinated deployment process; not yet applied to a live database (Docker was off), so run `npm run db:migrate` and `npm run db:drift` locally first.
- Apply migration `0021_campaign_failure_reason` through the coordinated deployment process. Before the first worker start with this version, check for old `SCHEDULED` campaigns: overdue ones are sent immediately.
- Apply migration `0022_recipient_variables` before starting this version of the API or worker.
- Apply migration `0023_participant_lists` before starting this version of the API or worker.
- Apply migration `0024_consent_provider_event` before starting this version of the worker, and subscribe the Meta app to the `user_preferences` webhook field.
- Apply migration `0025_conversations` before starting this version of the API or worker, and set `MESSAGE_RETENTION_DAYS` first if 365 days is not right: the worker deletes older content as soon as it starts.
- Apply migration `0026_team_members`, set the `GOOGLE_*` variables and run `npm run admin:create` before members sign in.
- Apply migration `0027_conversation_replies` before starting this version of the API or worker.
- Set `WHATSAPP_BUSINESS_ACCOUNT_ID` to enable template synchronization.

## Next work

- After business verification passes: repeat runbook step 9, then verify template sends for each component type (named body, header text, image header, URL button).
- Investigated the "Missing lock" worker errors from the first live send (2026-12-13): the first attempt stalled ~39 s before its first database read, so BullMQ's stalled check re-ran the job and the late attempt then lost its lock. Not a code defect: `moveToDelayed` + `DelayedError` passed 20/20 runs on BullMQ 6.7.10 (also with the production limiter and concurrency), and a cold Prisma query takes ~30 ms; the machine was critically low on memory at the time. Recovery behaved as designed and the outcome claim prevented a duplicate send. Revisit only if stalls recur with memory to spare.
- Account events are only stored for webhooks received after deployment. Earlier `account_update` payloads already in `WebhookEvent` are marked processed; backfill them only if an admin needs that history.
- Account events are matched to WABAs by Meta's `providerAccountId` across organizations; with more than one organization on the same WABA, each would see the other's events. Revisit if multi-organization deployment arrives.
- Meta's webhook field subscriptions: confirm `account_update`, `account_review_update` and `phone_number_quality_update` are ticked in the app's WhatsApp webhook configuration.
