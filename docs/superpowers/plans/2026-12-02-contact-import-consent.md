# Contact Import and Consent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (\`- [ ]\`) syntax for tracking.

**Goal:** Build safe CSV/XLSX contact import, durable consent suppression, and contact retrieval operations for campaign audiences.

**Architecture:** A dedicated contacts application service owns file parsing, preview, duplicate classification, batch persistence, and row-level outcomes. File decoders produce provider-neutral rows; Prisma remains behind repositories. The consent policy is the dispatch-time authority.

**Tech Stack:** TypeScript, Vitest, Prisma/PostgreSQL, Node.js, \`xlsx\`.

**Spec:** \`docs/superpowers/specs/2026-12-02-contact-import-consent-design.md\`

## Global Constraints

- Import and contact mutation require \`contact:write\`.
- Normalize WhatsApp numbers to E.164 before duplicate detection or persistence.
- Persist valid non-duplicates in batches of 500; never auto-merge duplicates.
- Consent history is append-only; campaign dispatch rechecks suppression.
- Do not evaluate spreadsheet formulas or persist file contents.
- Migration preserves existing contacts.

## Review Focus

- A quoted CSV field containing a comma must remain one field. Test in Task 1.
- A UTF-8 BOM header must map like an unprefixed header. Test in Task 1.
- A number duplicated within one file must flag its second row. Test in Task 3.
- A soft-deleted identity must be restored, never duplicated. Test in Task 5.
- A later opt-out must suppress a snapshotted campaign recipient. Test in Task 6.

---

### Task 1: Import File Decoders

**Files:**

- Create: \`src/modules/contacts/domain/import-file.ts\`
- Test: \`tests/contacts/import-file.test.ts\`
- Modify: \`package.json\`
- Modify: \`package-lock.json\`

**Interfaces:**

- Produces: \`decodeContactImport(file: ContactImportFile): Promise<ReadonlyArray<Record<string, string>>>\`.
- Produces: \`ContactImportFile = { name: string; content: Uint8Array }\`.

- [ ] **Step 1: Write failing decoder tests**

\`\`\`ts
expect(await decodeContactImport({ name: "contacts.csv", content: bytes('name,phone\\n"Ari, Jr",+628120000001') })).toEqual([
  { name: "Ari, Jr", phone: "+628120000001" },
]);
\`\`\`

Add tests for BOM headers, malformed quoting, first-sheet XLSX rows, formula cells, and unsupported extensions.

- [ ] **Step 2: Run test to verify failure**

Run: \`npm test -- --run tests/contacts/import-file.test.ts\`

Expected: FAIL because decoder does not exist.

- [ ] **Step 3: Implement \`decodeContactImport\`**

Install \`xlsx\`. Decode quote-aware CSV and first visible XLSX sheet into string records. Reject empty files, duplicate headers, formula cells, and unsupported extensions.

- [ ] **Step 4: Run test to verify pass**

Run: \`npm test -- --run tests/contacts/import-file.test.ts\`

Expected: PASS.

- [ ] **Step 5: Commit**

\`\`\`bash
git add package.json package-lock.json src/modules/contacts/domain/import-file.ts tests/contacts/import-file.test.ts
git commit -m "feat: decode contact import files"
\`\`\`

### Task 2: Import Domain Validation

**Files:**

- Create: \`src/modules/contacts/domain/contact-import.ts\`
- Test: \`tests/contacts/contact-import.test.ts\`

**Interfaces:**

- Consumes: \`normalizePhoneE164\` and \`validateContactInput\`.
- Produces: \`ContactImportMapping\`, \`ContactImportRow\`, \`ContactImportPreview\`, and \`validateImportRows(rows, mapping)\`.

- [ ] **Step 1: Write failing row-validation tests**

\`\`\`ts
expect(validateImportRows([{ mobile: "+62 812-0000-0001", full_name: "Ari" }], { phone: "mobile", name: "full_name" }).rows[0]).toMatchObject({
  rowNumber: 2, phoneE164: "+628120000001", name: "Ari", status: "VALID",
});
\`\`\`

Add tests for missing mapped headers, malformed phone, blank optional name, and stable row error codes.

- [ ] **Step 2: Run test to verify failure**

Run: \`npm test -- --run tests/contacts/contact-import.test.ts\`

Expected: FAIL because the import model does not exist.

- [ ] **Step 3: Implement \`validateImportRows\`**

Return error status per physical row; do not throw for individual row errors. Reuse existing E.164 validation.

- [ ] **Step 4: Run test to verify pass**

Run: \`npm test -- --run tests/contacts/contact-import.test.ts\`

Expected: PASS.

- [ ] **Step 5: Commit**

\`\`\`bash
git add src/modules/contacts/domain/contact-import.ts tests/contacts/contact-import.test.ts
git commit -m "feat: validate mapped contact import rows"
\`\`\`

### Task 3: Preview and Commit Import Service

**Files:**

- Create: \`src/modules/contacts/application/contact-import-service.ts\`
- Test: \`tests/contacts/contact-import-service.test.ts\`

**Interfaces:**

- Consumes: file decoder, row validator, \`AuthorizationContext\`, and \`AuditWriter\`.
- Produces: \`preview(context, file, mapping)\` and \`commit(context, previewId)\`.
- Requires repository methods \`findActivePhones\`, \`savePreview\`, \`getPreview\`, and \`createMany\`.

- [ ] **Step 1: Write failing service tests**

\`\`\`ts
await expect(service.preview(manager, csvFile, { phone: "phone" })).resolves.toMatchObject({
  totalRows: 3, validRows: 1, duplicateRows: 1, errorRows: 1,
});
\`\`\`

Add tests for stored duplicates, in-file duplicates, authorization, 500-record batching, repeat commit idempotency, progress, and audit events.

- [ ] **Step 2: Run test to verify failure**

Run: \`npm test -- --run tests/contacts/contact-import-service.test.ts\`

Expected: FAIL because \`ContactImportService\` does not exist.

- [ ] **Step 3: Implement preview and commit**

Require \`contact:write\`. Persist a durable preview. Commit valid non-duplicates only, in 500-record batches. Return imported, skipped, and error counts.

- [ ] **Step 4: Run test to verify pass**

Run: \`npm test -- --run tests/contacts/contact-import-service.test.ts\`

Expected: PASS.

- [ ] **Step 5: Commit**

\`\`\`bash
git add src/modules/contacts/application/contact-import-service.ts tests/contacts/contact-import-service.test.ts
git commit -m "feat: preview and commit contact imports"
\`\`\`

### Task 4: Durable Import Persistence

**Files:**

- Create: \`src/adapters/database/contact-import-repository.ts\`
- Create: \`prisma/migrations/0008_contact_imports/migration.sql\`
- Modify: \`prisma/schema.prisma\`
- Test: \`tests/contacts/prisma-contact-import-repository.test.ts\`

**Interfaces:**

- Implements the import repository required by Task 3.
- Produces durable import and row records keyed by organization and preview ID.

- [ ] **Step 1: Write failing repository tests**

\`\`\`ts
await repository.savePreview(preview);
await expect(repository.getPreview("org-1", preview.id)).resolves.toMatchObject({ id: preview.id, organizationId: "org-1" });
\`\`\`

Add organization isolation, repeated commit, and transaction tests.

- [ ] **Step 2: Run test to verify failure**

Run: \`npm test -- --run tests/contacts/prisma-contact-import-repository.test.ts\`

Expected: FAIL because adapter and schema records do not exist.

- [ ] **Step 3: Add migration and Prisma adapter**

Add import headers, lifecycle, counts, and row results. Store normalized values and error codes, never binary files. Use one transaction to mark a preview committed and create contacts.

- [ ] **Step 4: Generate client and run test**

Run: \`npm run db:generate && npm test -- --run tests/contacts/prisma-contact-import-repository.test.ts\`

Expected: PASS.

- [ ] **Step 5: Commit**

\`\`\`bash
git add prisma/schema.prisma prisma/migrations/0008_contact_imports/migration.sql src/adapters/database/contact-import-repository.ts tests/contacts/prisma-contact-import-repository.test.ts
git commit -m "feat: persist contact import previews"
\`\`\`

### Task 5: Contact Search, Pagination, and Soft Deletion

**Files:**

- Modify: \`src/modules/contacts/domain/contact.ts\`
- Modify: \`src/modules/contacts/application/contact-service.ts\`
- Modify: \`src/adapters/database/contact-repository.ts\`
- Modify: \`prisma/schema.prisma\`
- Modify: \`prisma/migrations/0008_contact_imports/migration.sql\`
- Test: \`tests/contacts/contact-service.test.ts\`
- Test: \`tests/contacts/prisma-contact-repository.test.ts\`

**Interfaces:**

- Produces: \`ContactService.list(context, query)\` and \`ContactService.remove(context, contactId)\`.
- Produces: \`ContactPage = { contacts: Contact[]; total: number; page: number; limit: number }\`.

- [ ] **Step 1: Write failing listing/removal tests**

\`\`\`ts
await expect(service.list(manager, { query: "Ari", page: 2, limit: 25 })).resolves.toMatchObject({ page: 2, limit: 25 });
await service.remove(manager, contactId);
expect(await repository.findByPhone("org-1", "+628120000001")).toBeNull();
\`\`\`

Add organization scope, limit bounds, normalized phone search, and soft-deleted identity restoration.

- [ ] **Step 2: Run test to verify failure**

Run: \`npm test -- --run tests/contacts/contact-service.test.ts tests/contacts/prisma-contact-repository.test.ts\`

Expected: FAIL because list/removal operations do not exist.

- [ ] **Step 3: Implement contact operations**

Add nullable \`deletedAt\` and stored name. Exclude deleted contacts from active lookup/listing. Restore the retained record for explicit import of its exact normalized identity.

- [ ] **Step 4: Generate client and run test**

Run: \`npm run db:generate && npm test -- --run tests/contacts/contact-service.test.ts tests/contacts/prisma-contact-repository.test.ts\`

Expected: PASS.

- [ ] **Step 5: Commit**

\`\`\`bash
git add prisma/schema.prisma prisma/migrations/0008_contact_imports/migration.sql src/modules/contacts/domain/contact.ts src/modules/contacts/application/contact-service.ts src/adapters/database/contact-repository.ts tests/contacts/contact-service.test.ts tests/contacts/prisma-contact-repository.test.ts
git commit -m "feat: list and soft-delete contacts"
\`\`\`

### Task 6: Authoritative Consent Suppression

**Files:**

- Modify: \`src/modules/contacts/domain/types.ts\`
- Modify: \`src/modules/contacts/application/consent-service.ts\`
- Modify: \`src/adapters/database/consent-policy.ts\`
- Test: \`tests/contacts/consent-service.test.ts\`
- Create: \`tests/contacts/consent-policy.test.ts\`
- Modify: \`tests/messaging/campaign-dispatch.test.ts\`

**Interfaces:**

- Produces: \`ConsentPolicy.check({ organizationId, senderId, recipientId }): Promise<ConsentDecision>\` returning \`SUPPRESSED\` for latest opt-out.

- [ ] **Step 1: Write failing consent-policy tests**

\`\`\`ts
await expect(policy.check({ organizationId: "org-1", senderId, recipientId })).resolves.toEqual({ eligible: false, reason: "SUPPRESSED" });
\`\`\`

Add no-consent, most-recent opt-in, sender isolation, history retention, and dispatch suppression tests.

- [ ] **Step 2: Run test to verify failure**

Run: \`npm test -- --run tests/contacts/consent-policy.test.ts tests/contacts/consent-service.test.ts tests/messaging/campaign-dispatch.test.ts\`

Expected: FAIL where suppression semantics are incomplete.

- [ ] **Step 3: Implement suppression semantics**

Keep records append-only. Validate non-empty source/scope. Resolve latest event by deterministic \`recordedAt\` and ID ordering. Never allow tags, membership, or a snapshot to override denial.

- [ ] **Step 4: Run test to verify pass**

Run: \`npm test -- --run tests/contacts/consent-policy.test.ts tests/contacts/consent-service.test.ts tests/messaging/campaign-dispatch.test.ts\`

Expected: PASS.

- [ ] **Step 5: Commit**

\`\`\`bash
git add src/modules/contacts/domain/types.ts src/modules/contacts/application/consent-service.ts src/adapters/database/consent-policy.ts tests/contacts/consent-service.test.ts tests/contacts/consent-policy.test.ts tests/messaging/campaign-dispatch.test.ts
git commit -m "fix: enforce consent suppression at dispatch"
\`\`\`

### Task 7: Import and Contact HTTP API

**Files:**

- Modify: \`src/api/v1/router.ts\`
- Modify: \`src/api/bootstrap.ts\`
- Test: \`tests/api/router.test.ts\`
- Test: \`tests/api/server.test.ts\`

**Interfaces:**

- Consumes Task 3 service.
- Produces \`POST /api/v1/contacts/import/previews\`, \`POST /api/v1/contacts/import/previews/:id/commit\`, \`GET /api/v1/contacts\`, and \`DELETE /api/v1/contacts/:id\`.

- [ ] **Step 1: Write failing route tests**

\`\`\`ts
const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts/import/previews", {
  method: "POST",
  body: JSON.stringify({ fileName: "contacts.csv", contentBase64, mapping: { phone: "phone", name: "name" } }),
}), dependencies());
expect(response.status).toBe(201);
\`\`\`

Add invalid base64, XLSX filenames, mapping errors, commit response, list query parsing, deletion, and auth/RBAC tests.

- [ ] **Step 2: Run test to verify failure**

Run: \`npm test -- --run tests/api/router.test.ts tests/api/server.test.ts\`

Expected: FAIL because routes do not exist.

- [ ] **Step 3: Implement routes and wiring**

Bound base64 payload size. Pass bytes to the application service. Return structured preview/error reports. Wire Prisma import repository in \`createApplication\`.

- [ ] **Step 4: Run test to verify pass**

Run: \`npm test -- --run tests/api/router.test.ts tests/api/server.test.ts\`

Expected: PASS.

- [ ] **Step 5: Commit**

\`\`\`bash
git add src/api/v1/router.ts src/api/bootstrap.ts tests/api/router.test.ts tests/api/server.test.ts
git commit -m "feat: expose contact import API"
\`\`\`

### Task 8: Documentation and Release Verification

**Files:**

- Modify: \`README.md\`
- Modify: \`docs/runbooks/reliable-messaging.md\`
- Test: \`tests/contacts/*.test.ts\`

**Interfaces:**

- Consumes all completed contact import and consent interfaces.

- [ ] **Step 1: Add route-level recovery test**

Test preview, commit, retry safety, opt-out recording, and campaign suppression across the public boundaries.

- [ ] **Step 2: Run test to verify pass**

Run: \`npm test -- --run tests/contacts tests/api/router.test.ts tests/messaging/campaign-dispatch.test.ts\`

Expected: PASS.

- [ ] **Step 3: Document operations**

Document CSV/XLSX input, base64 route contract, preview commit behavior, error reports, retry safety, consent history, and recovery of uncommitted previews.

- [ ] **Step 4: Run full release checks**

Run: \`npm run db:validate && npm run db:generate && npm run typecheck && npm test && docker compose config --quiet\`

Expected: PASS with no warnings.

- [ ] **Step 5: Commit**

\`\`\`bash
git add README.md docs/runbooks/reliable-messaging.md tests/contacts tests/api/router.test.ts tests/messaging/campaign-dispatch.test.ts
git commit -m "docs: document contact import operations"
\`\`\`

## Self-review

- Spec coverage: Tasks 1-4 cover CSV/XLSX, mapping, preview, validation, progress/error reports, duplicates, and durable persistence. Task 5 covers search, filters, pagination, and soft deletion. Task 6 covers consent history and suppression precedence. Task 7 exposes the HTTP API. Task 8 verifies recovery and documents operation.
- Type consistency: Task 1 produces rows consumed by Task 2; Task 2 produces rows consumed by Task 3; Task 4 implements Task 3 persistence; Task 7 consumes Task 3 APIs.
- Review focus: Tasks 1, 3, 5, and 6 each pin the listed failure modes to tests.
- Proportion: The plan specifies interfaces and observable behavior without transcribing production code.

