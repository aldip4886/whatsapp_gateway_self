import { describe, expect, it, vi } from "vitest";
import { commitResultMessage, createPreview } from "../../apps/web/lib/contact-import-api.js";

describe("contact import API client", () => {
  it("sends preview input with same-origin credentials", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ id: "preview-1", totalRows: 1 }), { status: 201 }));
    await expect(createPreview({ fileName: "contacts.csv", contentBase64: "cGhvbmU=", mapping: { phone: "phone" } }, fetcher)).resolves.toMatchObject({ id: "preview-1" });
    expect(fetcher).toHaveBeenCalledWith("/api/v1/contacts/import/previews", expect.objectContaining({ method: "POST", credentials: "include" }));
  });
});

describe("commit result message", () => {
  it("summarizes a fresh commit", () => {
    expect(commitResultMessage({ previewId: "p", imported: 92, skipped: 4, errors: 4, alreadyCommitted: false }))
      .toBe("Berhasil: 92 kontak diimpor, 4 duplikat dilewati, 4 baris error tidak diimpor.");
  });

  it("says when the preview had already been committed instead of repeating the count", () => {
    expect(commitResultMessage({ previewId: "p", imported: 0, skipped: 4, errors: 4, alreadyCommitted: true }))
      .toBe("Preview ini sudah di-commit sebelumnya; tidak ada kontak baru yang diimpor.");
  });

  it("does not claim success when nothing new was imported", () => {
    expect(commitResultMessage({ previewId: "p", imported: 0, skipped: 96, errors: 4, alreadyCommitted: false }))
      .toBe("Tidak ada kontak baru: 96 duplikat dilewati, 4 baris error tidak diimpor.");
  });
});
