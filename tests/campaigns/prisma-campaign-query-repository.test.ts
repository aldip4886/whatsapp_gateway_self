import { describe, expect, it } from "vitest";
import { PrismaCampaignQueryRepository } from "../../src/adapters/database/campaign-query-repository.js";

const row = {
  id: "campaign-1",
  name: "Promo",
  state: "DRAFT",
  approved: false,
  scheduledAt: null,
  updatedAt: new Date("2026-12-13T00:00:00Z"),
  senderId: "sender-1",
  approvalThreshold: 1000,
  message: { kind: "text", body: "Halo" },
  audience: { source: "segments", ids: ["s-1"] },
  _count: { recipients: 3 },
};

describe("PrismaCampaignQueryRepository", () => {
  it("lists the newest campaigns of an organization with recipient counts", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaCampaignQueryRepository({ campaign: { findMany: async (request: unknown) => { requests.push(request); return [row]; } } } as never);

    await expect(repository.list("org-1", "DRAFT")).resolves.toEqual([{
      id: "campaign-1", name: "Promo", state: "DRAFT", approved: false, recipientCount: 3, updatedAt: row.updatedAt,
      senderId: "sender-1", approvalThreshold: 1000, message: { kind: "text", body: "Halo" }, audience: { source: "segments", ids: ["s-1"] },
    }]);
    expect(requests[0]).toMatchObject({ where: { organizationId: "org-1", state: "DRAFT" }, orderBy: { updatedAt: "desc" }, take: 100 });
  });

  it("returns null audience for campaigns created before the audience was stored", async () => {
    const repository = new PrismaCampaignQueryRepository({ campaign: { findFirst: async () => ({ ...row, audience: null, scheduledAt: new Date("2026-12-20T00:00:00Z") }) } } as never);

    await expect(repository.get("org-1", "campaign-1")).resolves.toMatchObject({ audience: null, scheduledAt: new Date("2026-12-20T00:00:00Z") });
  });

  it("scopes a single lookup to the organization", async () => {
    const requests: unknown[] = [];
    const repository = new PrismaCampaignQueryRepository({ campaign: { findFirst: async (request: unknown) => { requests.push(request); return null; } } } as never);

    await expect(repository.get("org-1", "campaign-9")).resolves.toBeNull();
    expect(requests[0]).toMatchObject({ where: { id: "campaign-9", organizationId: "org-1" } });
  });
});
