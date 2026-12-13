import { describe, expect, it } from "vitest";
import { CampaignQueryService } from "../../src/modules/campaigns/application/campaign-queries.js";
import type { CampaignDetail } from "../../src/modules/campaigns/domain/types.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const analyst: AuthorizationContext = { userId: "user-2", organizationId: "org-1", roles: ["ANALYST"] };
const detail: CampaignDetail = {
  id: "campaign-1",
  name: "Promo",
  state: "DRAFT",
  approved: false,
  recipientCount: 3,
  updatedAt: new Date("2026-12-13T00:00:00Z"),
  senderId: "sender-1",
  approvalThreshold: 1_000,
  message: { kind: "text", body: "Halo" },
  audience: { source: "tags", ids: ["t-1"] },
};

describe("CampaignQueryService", () => {
  it("lists campaigns of the caller organization, optionally by state", async () => {
    const calls: unknown[] = [];
    const service = new CampaignQueryService({ list: async (...args) => { calls.push(args); return [detail]; }, get: async () => null });

    await expect(service.list(analyst, { state: "DRAFT" })).resolves.toHaveLength(1);
    await service.list(analyst, {});
    expect(calls).toEqual([["org-1", "DRAFT"], ["org-1", undefined]]);
  });

  it("rejects an unknown state filter", async () => {
    const service = new CampaignQueryService({ list: async () => [], get: async () => null });

    await expect(service.list(analyst, { state: "BOGUS" })).rejects.toThrow("Invalid campaign state filter.");
  });

  it("requires campaign:read", async () => {
    const service = new CampaignQueryService({ list: async () => [], get: async () => null });

    await expect(service.list({ userId: "u", organizationId: "org-1", roles: [] }, {})).rejects.toThrow("Permission denied");
  });

  it("returns one campaign or a not-found error scoped to the organization", async () => {
    const lookups: unknown[] = [];
    const service = new CampaignQueryService({ list: async () => [], get: async (...args) => { lookups.push(args); return args[1] === "campaign-1" ? detail : null; } });

    await expect(service.get(analyst, "campaign-1")).resolves.toEqual(detail);
    await expect(service.get(analyst, "missing")).rejects.toThrow("Campaign was not found in the authorized organization.");
    expect(lookups).toEqual([["org-1", "campaign-1"], ["org-1", "missing"]]);
  });
});
