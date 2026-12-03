import { describe, expect, it } from "vitest";
import { ContactImportService, type ContactImportPreview, type ContactImportRepository } from "../../src/modules/contacts/application/contact-import-service.js";

const manager = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const };
const file = { name: "contacts.csv", content: new TextEncoder().encode("phone,name\n+628120000001,Ari\n+628120000001,Ari Duplicate\ninvalid,Bad") };

describe("ContactImportService", () => {
  it("previews validation and duplicate outcomes before persistence", async () => {
    const saved: unknown[] = [];
    const service = new ContactImportService({
      findActivePhones: async () => new Set<string>(),
      savePreview: async (preview) => { saved.push(preview); },
      getPreview: async () => { throw new Error("not expected"); },
      commit: async () => { throw new Error("not expected"); },
    }, { record: async () => {} });

    const preview = await service.preview(manager, file, { phone: "phone", name: "name" });

    expect(preview).toMatchObject({ totalRows: 3, validRows: 1, duplicateRows: 1, errorRows: 1 });
    expect(saved).toHaveLength(1);
  });

  it("commits valid rows in batches and repeats safely", async () => {
    const committed: unknown[] = [];
    const preview: ContactImportPreview = {
      id: "preview-1", organizationId: "org-1", status: "PENDING" as const, totalRows: 1, validRows: 1, duplicateRows: 0, errorRows: 0,
      rows: [{ rowNumber: 2, status: "VALID" as const, phoneE164: "+628120000001", name: "Ari" }],
    };
    const repository: ContactImportRepository = {
      findActivePhones: async () => new Set(),
      savePreview: async () => {},
      getPreview: async () => preview,
      commit: async () => { if (preview.status === "PENDING") { committed.push(...preview.rows.filter((row) => row.status === "VALID")); preview.status = "COMMITTED"; } return preview; },
    };
    const service = new ContactImportService(repository, { record: async () => {} });

    await expect(service.commit(manager, preview.id)).resolves.toEqual({ previewId: preview.id, imported: 1, skipped: 0, errors: 0 });
    await expect(service.commit(manager, preview.id)).resolves.toEqual({ previewId: preview.id, imported: 1, skipped: 0, errors: 0 });
    expect(committed).toHaveLength(1);
  });
});
