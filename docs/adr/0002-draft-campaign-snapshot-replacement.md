# ADR 0002: Replace recipient snapshots only while a campaign is DRAFT

## Status

Accepted on 2026-12-08.

## Context

Campaign managers need to correct a draft's content or audience before it is scheduled or dispatched. Recipient snapshots must stay immutable for operational campaign runs.

## Decision

`PATCH /api/v1/campaigns/:id` accepts a complete validated draft payload. Within one database transaction, it confirms organization ownership and `DRAFT` state, resolves the new audience, replaces all recipient rows, updates message metadata, and clears approval. Non-DRAFT campaigns cannot be edited through this path.

## Consequences

Scheduled, queued, running, completed, failed, paused, and cancelled campaigns retain their recipient snapshots. A changed draft requires approval again when its resolved audience exceeds the configured threshold. Audit events identify both the update and replacement snapshot.
