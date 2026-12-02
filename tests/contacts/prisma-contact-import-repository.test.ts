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
});
