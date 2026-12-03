# Contact Import Preview UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement task-by-task.

**Goal:** Provide an authenticated admin screen for upload, column mapping, preview, and idempotent commit of contact imports.

**Architecture:** Add a minimal Next.js admin app under `apps/web`. It calls the existing versioned API and renders API-owned row outcomes; it never parses import files or decides eligibility.

**Tech Stack:** Next.js, React, TypeScript, existing REST API.

**Spec:** `docs/superpowers/specs/2026-12-02-contact-import-consent-design.md`

## Global Constraints

- Require the existing authenticated session and surface API authorization failures.
- Limit upload input to CSV/XLSX and preserve preview-before-commit workflow.
- Never expose raw uploaded contents after preview or bypass server-side validation.

## Review Focus

- Invalid base64 or unsupported files show a recoverable error.
- Commit retries show existing outcome without double-submission UI state.
- Valid, duplicate, and invalid rows remain visually distinct.
- Session expiry is actionable instead of silently losing work.
- Large previews remain paginated or bounded in the browser.

### Task 1: Web app scaffold and API client

**Files:** Create `apps/web/package.json`, `apps/web/app/layout.tsx`, `apps/web/app/page.tsx`, `apps/web/lib/contact-import-api.ts`; Test `apps/web/lib/contact-import-api.test.ts`.

**Interfaces:** Produce `createPreview(input)` and `commitPreview(id)` typed from API responses.

- [ ] Write failing client tests for successful preview, invalid payload, and authorization error.
- [ ] Implement a typed API client using `fetch` and same-origin credentials.
- [ ] Add Next.js application scaffold and test command.
- [ ] Run client tests and TypeScript checks.
- [ ] Commit `feat: scaffold contact import admin app`.

### Task 2: Upload and mapping screen

**Files:** Modify `apps/web/app/page.tsx`; Test `apps/web/app/page.test.tsx`.

**Interfaces:** Consume `createPreview({ fileName, contentBase64, mapping })`.

- [ ] Write failing UI tests for CSV/XLSX selection, phone mapping, optional name mapping, and disabled submit state.
- [ ] Implement file-to-base64 conversion and mapping form.
- [ ] Display recoverable validation and network errors.
- [ ] Run UI tests.
- [ ] Commit `feat: add contact import upload form`.

### Task 3: Preview and commit screen

**Files:** Modify `apps/web/app/page.tsx`; Test `apps/web/app/page.test.tsx`.

**Interfaces:** Consume preview counts, rows, and `commitPreview(previewId)`.

- [ ] Write failing UI tests for counts, row status rendering, commit success, and retryable commit failure.
- [ ] Render bounded preview rows, summary cards, and a guarded commit action.
- [ ] Preserve preview ID after a failed commit so retry uses the same server preview.
- [ ] Run UI tests and production build.
- [ ] Commit `feat: add contact import preview and commit UI`.

### Task 4: Documentation and verification

**Files:** Modify `README.md`, `HANDOFF.md`.

- [ ] Document local web startup and API proxy configuration.
- [ ] Run web tests, web build, backend typecheck, and backend suite.
- [ ] Commit `docs: document contact import preview UI`.
