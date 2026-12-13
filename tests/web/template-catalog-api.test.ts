import { describe, expect, it, vi } from "vitest";
import { listTemplates, syncTemplates } from "../../apps/web/lib/template-catalog-api.js";

describe("template catalog API client", () => {
  it("lists templates with same-origin credentials", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify([{ id: "t-1", providerTemplateId: "welcome", name: "welcome", language: "id", category: "UTILITY", status: "APPROVED", variables: ["1"] }]), { status: 200 }));

    await expect(listTemplates(fetcher)).resolves.toMatchObject([{ providerTemplateId: "welcome" }]);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/templates", expect.objectContaining({ credentials: "include" }));
  });

  it("starts a provider sync with a POST and returns the summary", async () => {
    const summary = { created: 1, updated: 0, unchanged: 2, deactivated: 0, skipped: [] };
    const fetcher = vi.fn(async () => new Response(JSON.stringify(summary), { status: 200 }));

    await expect(syncTemplates(fetcher)).resolves.toEqual(summary);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/templates/sync", expect.objectContaining({ method: "POST", credentials: "include" }));
  });

  it("surfaces the API error message", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ error: "Permission denied: template:write" }), { status: 403 }));

    await expect(syncTemplates(fetcher)).rejects.toThrow("Permission denied: template:write");
  });

  it("falls back to a readable message when the error body is not JSON", async () => {
    const fetcher = vi.fn(async () => new Response("Bad gateway", { status: 502 }));

    await expect(listTemplates(fetcher)).rejects.toThrow("Katalog template gagal dimuat.");
  });
});
