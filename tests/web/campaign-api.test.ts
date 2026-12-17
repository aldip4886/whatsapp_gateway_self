import { describe, expect, it, vi } from "vitest";
import { getCampaign, listDraftCampaigns, previewRecipients, saveDraft } from "../../apps/web/lib/campaign-api.js";
import { listGroups, listSegments, listTags, saveSegment } from "../../apps/web/lib/audience-api.js";

const ok = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("campaign and audience API clients", () => {
  it("lists draft campaigns and reads one campaign", async () => {
    const fetcher = ok([]);
    await listDraftCampaigns(fetcher);
    await getCampaign("c 1", ok({ id: "c 1" }));
    expect(fetcher).toHaveBeenCalledWith("/api/v1/campaigns?state=DRAFT", expect.objectContaining({ credentials: "include" }));
  });

  it("creates a new draft with POST and updates an existing one with PATCH", async () => {
    const create = ok({ id: "c-1" }, 201);
    const update = ok({ id: "c-1" });
    const payload = { name: "P", senderId: "s", message: { kind: "text" as const, body: "Halo" }, tagIds: ["t"] };

    await saveDraft(undefined, payload, create);
    await saveDraft("c-1", payload, update);
    expect(create).toHaveBeenCalledWith("/api/v1/campaigns", expect.objectContaining({ method: "POST", body: JSON.stringify(payload) }));
    expect(update).toHaveBeenCalledWith("/api/v1/campaigns/c-1", expect.objectContaining({ method: "PATCH" }));
  });

  it("previews the message for real recipients", async () => {
    const preview = { recipientCount: 2, missingCount: 0, ineligibleCount: 0, samples: [{ name: "Ari", rendered: "Hai Ari" }] };
    const fetcher = vi.fn(async () => new Response(JSON.stringify(preview), { status: 200 }));
    const payload = { tagIds: ["tag-1"], message: { kind: "template" as const, templateId: "promo", language: "id", variables: { "1": { field: "name" as const } } } };

    await expect(previewRecipients(payload, fetcher)).resolves.toEqual(preview);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/campaigns/preview/recipients", expect.objectContaining({ method: "POST", body: JSON.stringify(payload) }));
  });

  it("lists tags, groups, and segments and saves segments", async () => {
    const fetcher = ok([]);
    await listTags(fetcher);
    await listGroups(fetcher);
    await listSegments(fetcher);
    expect(fetcher.mock.calls.map((call) => (call as unknown[])[0])).toEqual(["/api/v1/tags", "/api/v1/groups", "/api/v1/segments"]);

    const save = ok({ id: "s-1" });
    await saveSegment("s-1", { name: "S", match: "ANY", tagIds: [], groupIds: [], fieldRules: [] }, save);
    expect(save).toHaveBeenCalledWith("/api/v1/segments/s-1", expect.objectContaining({ method: "PATCH" }));
  });

  it("surfaces API errors", async () => {
    await expect(getCampaign("c-1", ok({ error: "Campaign was not found in the authorized organization." }, 404))).rejects.toThrow("Campaign was not found");
  });
});
