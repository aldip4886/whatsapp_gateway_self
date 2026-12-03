import { describe, expect, it, vi } from "vitest";
import { createPreview } from "../../apps/web/lib/contact-import-api.js";

describe("contact import API client", () => {
  it("sends preview input with same-origin credentials", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ id: "preview-1", totalRows: 1 }), { status: 201 }));
    await expect(createPreview({ fileName: "contacts.csv", contentBase64: "cGhvbmU=", mapping: { phone: "phone" } }, fetcher)).resolves.toMatchObject({ id: "preview-1" });
    expect(fetcher).toHaveBeenCalledWith("/api/v1/contacts/import/previews", expect.objectContaining({ method: "POST", credentials: "include" }));
  });
});
