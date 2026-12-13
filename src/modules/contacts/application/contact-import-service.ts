import { randomUUID } from "node:crypto";
import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { decodeContactImport, type ContactImportFile } from "../domain/import-file.js";
import { validateImportRows, type ContactImportMapping, type ContactImportRow } from "../domain/contact-import.js";
import type { AuditWriter } from "../../../platform/audit.js";

type PreviewRow = ContactImportRow | { rowNumber: number; status: "DUPLICATE"; phoneE164: string; name?: string; duplicateOf: "IMPORT" | "EXISTING" };

export type ContactImportPreview = {
  id: string;
  organizationId: string;
  status: "PENDING" | "COMMITTED";
  totalRows: number;
  validRows: number;
  duplicateRows: number;
  errorRows: number;
  rows: ReadonlyArray<PreviewRow>;
};

/** `imported` counts contacts created by this call; a repeated commit imports nothing. */
export type ContactImportCommitResult = { previewId: string; imported: number; skipped: number; errors: number; alreadyCommitted: boolean };

export interface ContactImportRepository {
  findActivePhones(organizationId: string, phones: ReadonlySet<string>): Promise<ReadonlySet<string>>;
  savePreview(preview: ContactImportPreview): Promise<void>;
  getPreview(organizationId: string, previewId: string): Promise<ContactImportPreview | null>;
  /** Commits a PENDING preview once; `committedNow` is false when it had already been committed. */
  commit(organizationId: string, previewId: string): Promise<{ preview: ContactImportPreview; committedNow: boolean } | null>;
}

export class ContactImportService {
  constructor(private readonly repository: ContactImportRepository, private readonly audit: AuditWriter) {}

  async preview(context: AuthorizationContext, file: ContactImportFile, mapping: ContactImportMapping): Promise<ContactImportPreview> {
    requirePermission(context, "contact:write");
    const validated = validateImportRows(await decodeContactImport(file), mapping).rows;
    const existing = await this.repository.findActivePhones(context.organizationId, new Set(validated.flatMap((row) => row.status === "VALID" ? [row.phoneE164] : [])));
    const seen = new Set<string>();
    const rows: PreviewRow[] = validated.map((row) => {
      if (row.status !== "VALID") return row;
      const duplicateOf = existing.has(row.phoneE164) ? "EXISTING" : seen.has(row.phoneE164) ? "IMPORT" : undefined;
      seen.add(row.phoneE164);
      return duplicateOf === undefined ? row : { ...row, status: "DUPLICATE", duplicateOf };
    });
    const preview: ContactImportPreview = {
      id: randomUUID(), organizationId: context.organizationId, status: "PENDING", totalRows: rows.length,
      validRows: rows.filter((row) => row.status === "VALID").length,
      duplicateRows: rows.filter((row) => row.status === "DUPLICATE").length,
      errorRows: rows.filter((row) => row.status === "INVALID").length,
      rows,
    };
    await this.repository.savePreview(preview);
    await this.audit.record({ organizationId: context.organizationId, type: "contact.import.previewed", payload: { previewId: preview.id, totalRows: preview.totalRows } });
    return preview;
  }

  async commit(context: AuthorizationContext, previewId: string): Promise<ContactImportCommitResult> {
    requirePermission(context, "contact:write");
    const result = await this.repository.commit(context.organizationId, previewId);
    if (!result) throw new Error("Contact import preview was not found in the authorized organization.");
    const { preview, committedNow } = result;
    const summary = { previewId: preview.id, skipped: preview.duplicateRows, errors: preview.errorRows };
    if (!committedNow) return { ...summary, imported: 0, alreadyCommitted: true };
    const imported = preview.rows.filter((row): row is Extract<PreviewRow, { status: "VALID" }> => row.status === "VALID").length;
    await this.audit.record({ organizationId: context.organizationId, type: "contact.import.committed", payload: { previewId: preview.id, imported } });
    return { ...summary, imported, alreadyCommitted: false };
  }
}
