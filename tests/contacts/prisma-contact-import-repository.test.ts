import { describe, expect, it } from "vitest";
import { PrismaContactImportRepository } from "../../src/adapters/database/contact-import-repository.js";

describe("PrismaContactImportRepository", () => {
  it("scopes persisted previews to their organization", async () => {
    const saved: unknown[] = [];
    const repository = new PrismaContactImportRepository({
      contactImport: {
        create: async ({ data }: { data: unknown }) => { saved.push(data); return data; },
        findFirst: async () => null,
      },
    } as never);
    await repository.savePreview({
      id: "preview-1", organizationId: "org-1", status: "PENDING", totalRows: 1, validRows: 1, duplicateRows: 0, errorRows: 0,
      rows: [{ rowNumber: 2, status: "VALID", phoneE164: "+628120000001", name: "Ari" }],
    });
    expect(saved[0]).toMatchObject({ id: "preview-1", organizationId: "org-1" });
  });

  it("restores a soft-deleted imported identity instead of creating a duplicate", async () => {
    const updates: unknown[] = [];
    const creates: unknown[] = [];
    const contact = {
      updateMany: async (request: unknown) => { updates.push(request); return { count: 1 }; },
      createMany: async (request: unknown) => { creates.push(request); return { count: 0 }; },
    };
    const repository = new PrismaContactImportRepository({
      $transaction: async (operation: (transaction: { contact: typeof contact }) => Promise<void>) => operation({ contact }),
    } as never);

    await repository.createMany("org-1", [{ phoneE164: "+628120000001", name: "Ari" }]);

    expect(updates).toEqual([{ where: { organizationId: "org-1", phoneE164: "+628120000001", deletedAt: { not: null } }, data: { deletedAt: null, name: "Ari" } }]);
    expect(creates).toEqual([{ data: [{ organizationId: "org-1", phoneE164: "+628120000001", name: "Ari" }], skipDuplicates: true }]);
  });
});
