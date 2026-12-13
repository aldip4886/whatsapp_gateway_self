import type { ContactImportPreview, ContactImportRepository } from "../../modules/contacts/application/contact-import-service.js";
import type { DatabaseClient } from "./prisma-client.js";

export class PrismaContactImportRepository implements ContactImportRepository {
  constructor(private readonly database: DatabaseClient) {}

  async findActivePhones(organizationId: string, phones: ReadonlySet<string>): Promise<ReadonlySet<string>> {
    const contacts = await this.database.contact.findMany({ where: { organizationId, phoneE164: { in: [...phones] }, deletedAt: null }, select: { phoneE164: true } });
    return new Set(contacts.map((contact) => contact.phoneE164));
  }

  async savePreview(preview: ContactImportPreview): Promise<void> {
    await this.database.contactImport.create({
      data: {
        id: preview.id, organizationId: preview.organizationId, status: preview.status, totalRows: preview.totalRows,
        validRows: preview.validRows, duplicateRows: preview.duplicateRows, errorRows: preview.errorRows,
        rows: { create: preview.rows.map((row) => ({
          rowNumber: row.rowNumber, status: row.status,
          ...("phoneE164" in row ? { phoneE164: row.phoneE164 } : {}),
          ...("name" in row && row.name !== undefined ? { name: row.name } : {}),
          ...("duplicateOf" in row ? { duplicateOf: row.duplicateOf } : {}),
          ...("errors" in row ? { errors: row.errors } : {}),
        })) },
      },
    });
  }

  async getPreview(organizationId: string, previewId: string): Promise<ContactImportPreview | null> {
    const preview = await this.database.contactImport.findFirst({ where: { id: previewId, organizationId }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
    if (!preview) return null;
    return { ...preview, rows: preview.rows.map((row) => row.status === "VALID"
      ? { rowNumber: row.rowNumber, status: "VALID" as const, phoneE164: row.phoneE164!, ...(row.name ? { name: row.name } : {}) }
      : row.status === "DUPLICATE"
        ? { rowNumber: row.rowNumber, status: "DUPLICATE" as const, phoneE164: row.phoneE164!, duplicateOf: row.duplicateOf as "IMPORT" | "EXISTING", ...(row.name ? { name: row.name } : {}) }
        : { rowNumber: row.rowNumber, status: "INVALID" as const, errors: row.errors as never }),
    };
  }

  async commit(organizationId: string, previewId: string): Promise<{ preview: ContactImportPreview; committedNow: boolean } | null> {
    const committedNow = await this.database.$transaction(async (database) => {
      const preview = await database.contactImport.findFirst({ where: { id: previewId, organizationId }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
      if (!preview || preview.status === "COMMITTED") return false;
      const claimed = await database.contactImport.updateMany({ where: { id: previewId, organizationId, status: "PENDING" }, data: { status: "COMMITTED" } });
      if (claimed.count === 0) return false;
      const contacts = preview.rows.filter((row) => row.status === "VALID").map((row) => ({ phoneE164: row.phoneE164!, ...(row.name ? { name: row.name } : {}) }));
      for (const contact of contacts) {
        await database.contact.updateMany({
          where: { organizationId, phoneE164: contact.phoneE164, deletedAt: { not: null } },
          data: { deletedAt: null, ...(contact.name === undefined ? {} : { name: contact.name }) },
        });
      }
      await database.contact.createMany({
        data: contacts.map((contact) => ({ organizationId, phoneE164: contact.phoneE164, ...(contact.name === undefined ? {} : { name: contact.name }) })),
        skipDuplicates: true,
      });
      return true;
    });
    const preview = await this.getPreview(organizationId, previewId);
    return preview ? { preview, committedNow } : null;
  }
}
