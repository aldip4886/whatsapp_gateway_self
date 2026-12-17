# Spec: Campaign Delivery Completion

Phase: MVP. Extends `reliable-core-messaging.md`; closes gaps found on 2026-12-17.

## Problem Statement

The core messaging code can dispatch a campaign, but a campaign manager cannot yet run one from start to finish:

- Every recipient receives the same template variables, so a message cannot greet people by name.
- `POST /api/v1/campaigns/:id/schedule` stores `SCHEDULED` and `scheduledAt`, but nothing starts the campaign when the time arrives.
- Training participants and schedules are kept in Excel or CSV files. The contact import reads only a phone number and a name, skips contacts that already exist, and records no consent.
- The admin site only edits drafts. Sending, scheduling, pausing and reading results require direct API calls.

## Solution

Resolve variables per recipient and freeze them with the recipient snapshot, start due campaigns from the worker, build a campaign audience from a participant file, and add a campaign page that controls a campaign and shows its delivery results.

## User Stories

1. As a campaign manager, I want a template variable filled from each contact's data, so that messages are personal.
2. As a campaign manager, I want a fallback for contacts with missing data, so that nobody receives a blank greeting.
3. As a campaign manager, I want to preview the message for real recipients, so that I catch mistakes before sending.
4. As a campaign manager, I want a scheduled campaign to start on its own, so that I do not have to be online.
5. As a campaign manager, I want a contact who opts out after scheduling to be skipped, so that one opt-out does not stop everyone else.
6. As a campaign manager, I want to send, schedule, pause, resume and cancel from the admin site.
7. As a training organizer, I want to upload a participant list and use its columns (training, date, place) in the message, so that each participant gets the right details.
8. As a campaign manager, I want sent, delivered, read, replied and failed counts with failure reasons.

## Implementation Decisions

- A template variable is either a fixed value or a contact field with a fallback. The first supported field is `name`; custom fields are added when contacts have them. Existing drafts with plain string variables stay valid as fixed values.
- A participant file is an audience: its rows and column values belong to that upload, not to the contact, because one person can attend several trainings. Template variables can use its columns.
- Consent is recorded from a file only for rows that state it, with a source. Uploading a list is not consent by itself. A participant who answers no is left out of the list.
- Values are resolved when the recipient snapshot is created and stored with it. Retries and later contact edits never change what a recipient receives.
- A contact field without a value and without a fallback blocks the draft and names the number of affected contacts.
- The worker starts due campaigns. The claim is a conditional state change, so several workers or a restart cannot start one campaign twice. A campaign overdue because the worker was down starts when it returns.
- Starting a due campaign runs the same preflight as a manual dispatch. A failure moves the campaign to `FAILED` with a visible reason and an audit event. The campaign passes through `QUEUED` first, so no new failure transition is needed.
- Suppressed recipients are skipped and counted during dispatch, not treated as a campaign-level failure. A campaign with no eligible recipients still cannot start.
- A campaign paused while `SCHEDULED` returns to `SCHEDULED` on resume. It must not become `RUNNING` without queued jobs.
- Times are stored in UTC and entered and shown in the user's local time zone with the zone named.
- Results use the existing analytics service and permissions.

## Testing Decisions

- Test at the application seam with fake queue, provider and clock: variable resolution, fallback, frozen values, due-campaign claim, overdue start, opt-out after scheduling, and resume after pause.
- Cover two workers claiming the same campaign against PostgreSQL.

## Out of Scope

- A/B testing, random sender rotation, text spinning, and send-time optimization.
- Recurring campaigns and multiple active senders.
- A live connection to the training system; files are the only source for now.
