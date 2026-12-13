# ADR 0001: Store saved contact segment rules relationally

## Status

Accepted on 2026-12-07.

## Context

Campaign managers need saved, reusable audiences. A segment must stay organization-scoped, validate that referenced tags and groups belong to that organization, and resolve contacts only when a campaign snapshot is created.

## Decision

Store each segment in `ContactSegment`. Store tag and group rules in `ContactSegmentTag` and `ContactSegmentGroup`. A segment has `ANY` or `ALL` match semantics across its rules. Campaign authoring receives `segmentIds` as exactly one audience source. The campaign repository resolves rules against active contacts and writes the resulting immutable recipient snapshot in its existing transaction.

## Consequences

Foreign keys prevent dangling rules and query indexes support rule lookup. Segment membership is dynamic until campaign creation, then immutable in the campaign recipient snapshot. Segment edits replace the complete rule set atomically and do not alter existing campaign snapshots. Contact-field filters remain follow-up work and must use this resolver boundary.

## Amendment 2026-12-13: contact-field rules

Segments also store `ContactSegmentField` rows (`field`, `operator`, `value`). Supported fields are `name` (matched case-insensitively) and `phoneE164`; operators are `EQUALS`, `STARTS_WITH`, and `CONTAINS`. Field rules combine with tag and group rules under the same `ANY`/`ALL` semantics and resolve in the same campaign snapshot transaction. The segment service caps a segment at 20 field rules of at most 100 characters, rejects duplicates, and requires phone values to be digits with an optional leading `+`. Adding a field means extending the enum, the service allow-list, and the resolver mapping together.
