import { describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { createApiServer } from "../../src/api/server.js";
import type { ApiDependencies } from "../../src/api/v1/router.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";
import type { ContactInput } from "../../src/modules/contacts/domain/contact.js";

function dependencies(): ApiDependencies {
  return {
    authenticator: { authenticate: async () => ({ userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const }) },
    campaigns: { dispatchCampaign: async () => ({ campaignId: "campaign-1", queued: 1, suppressed: 0 }) } as never,
    contacts: { create: async (_context: AuthorizationContext, input: Omit<ContactInput, "organizationId">) => ({ id: "contact-1", organizationId: "org-1", phoneE164: input.phone, createdAt: new Date(), updatedAt: new Date() }) } as never,
  };
}

describe("Node API server", () => {
  it("serves the v1 router over HTTP", async () => {
    const server = createApiServer(dependencies());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/contacts`, { method: "POST", headers: { "x-request-id": "trace-1" }, body: JSON.stringify({ phone: "+628120000001" }) });
      expect(response.status).toBe(201);
      expect(response.headers.get("x-request-id")).toBe("trace-1");
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
