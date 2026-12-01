import { describe, expect, it } from "vitest";
import { handleApiRequest, type ApiDependencies } from "../../src/api/v1/router.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";
import type { ContactInput } from "../../src/modules/contacts/domain/contact.js";

function dependencies(): ApiDependencies {
  return {
    authenticator: { authenticate: async () => ({ userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const }) },
    campaigns: { dispatchCampaign: async () => ({ campaignId: "campaign-1", queued: 1, suppressed: 0 }) } as never,
    contacts: { create: async (_context: AuthorizationContext, input: Omit<ContactInput, "organizationId">) => ({ id: "contact-1", organizationId: "org-1", phoneE164: input.phone, createdAt: new Date(), updatedAt: new Date() }) } as never,
  };
}

describe("v1 API router", () => {
  it("dispatches a campaign through the application service", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/campaign-1/dispatch", { method: "POST" }), dependencies());
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ campaignId: "campaign-1", queued: 1, suppressed: 0 });
  });

  it("creates a contact and validates the request body", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts", { method: "POST", body: JSON.stringify({ phone: "+628120000001" }) }), dependencies());
    expect(response.status).toBe(201);
  });

  it("returns 400 for a missing contact phone", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts", { method: "POST", body: "{}" }), dependencies());
    expect(response.status).toBe(400);
  });

  it("returns 429 when the caller exceeds the rate limit", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost/api/v1/contacts", { method: "POST", body: JSON.stringify({ phone: "+628120000001" }) }),
      { ...dependencies(), rateLimiter: { allow: async () => false } },
    );
    expect(response.status).toBe(429);
  });

  it("serves readiness without authentication", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost/health/ready"),
      { ...dependencies(), health: { readiness: async () => ({ ready: true, checks: { database: "ok", redis: "ok" } }) } as never },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ready: true });
  });

  it("serves organization-scoped campaign metrics and CSV exports", async () => {
    const filters: unknown[] = [];
    const analytics = {
      report: async (_context: AuthorizationContext, filter: unknown) => { filters.push(filter); return [{ campaignId: "campaign-1", delivered: 1 }]; },
      exportCsv: async (_context: AuthorizationContext, filter: unknown) => { filters.push(filter); return '"campaign_id"\r\n'; },
    };
    const deps = { ...dependencies(), analytics: analytics as never };
    const metrics = await handleApiRequest(new Request("http://localhost/api/v1/analytics/campaigns?campaignId=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa&from=2026-11-01T00:00:00.000Z"), deps);
    const csv = await handleApiRequest(new Request("http://localhost/api/v1/analytics/campaigns/export.csv?campaignId=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"), deps);

    expect(metrics.status).toBe(200);
    await expect(metrics.json()).resolves.toMatchObject({ campaigns: [{ delivered: 1 }] });
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(filters).toHaveLength(2);
  });

  it("records consent changes through the authorized contact route", async () => {
    let consentInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/consent", {
      method: "POST",
      body: JSON.stringify({ senderId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", status: "OPTED_OUT", source: "chat", scope: "service-updates" }),
    }), {
      ...dependencies(),
      consent: { record: async (_context: AuthorizationContext, input: unknown) => { consentInput = input; return { id: "consent-1" }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(consentInput).toMatchObject({ status: "OPTED_OUT", scope: "service-updates" });
  });
});
