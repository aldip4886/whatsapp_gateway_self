import { randomUUID } from "node:crypto";
import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { decodeContactImport, type ContactImportFile } from "../domain/import-file.js";
import { validateImportRows, type ContactImportMapping, type ContactImportRow } from "../domain/contact-import.js";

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

export interface ContactImportRepository {
  findActivePhones(organizationId: string, phones: ReadonlySet<string>): Promise<ReadonlySet<string>>;
  savePreview(preview: ContactImportPreview): Promise<void>;
  getPreview(organizationId: string, previewId: string): Promise<ContactImportPreview | null>;
  createMany(organizationId: string, contacts: ReadonlyArray<{ phoneE164: string; name?: string }>): Promise<void>;
  markCommitted(organizationId: string, previewId: string): Promise<void>;
}

export class ContactImportService {
  constructor(private readonly repository: ContactImportRepository) {}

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
    return preview;
  }

  async commit(context: AuthorizationContext, previewId: string): Promise<{ previewId: string; imported: number; skipped: number; errors: number }> {
    requirePermission(context, "contact:write");
    const preview = await this.repository.getPreview(context.organizationId, previewId);
    if (!preview) throw new Error("Contact import preview was not found in the authorized organization.");
    const contacts = preview.rows.filter((row): row is Extract<PreviewRow, { status: "VALID" }> => row.status === "VALID");
    if (preview.status === "PENDING") {
      for (let index = 0; index < contacts.length; index += 500) {
        await this.repository.createMany(context.organizationId, contacts.slice(index, index + 500));
      }
      await this.repository.markCommitted(context.organizationId, preview.id);
    }
    return { previewId: preview.id, imported: contacts.length, skipped: preview.duplicateRows, errors: preview.errorRows };
  }
}
