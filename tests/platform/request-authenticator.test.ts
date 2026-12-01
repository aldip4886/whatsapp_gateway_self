import { describe, expect, it } from "vitest";
import { RequestAuthenticatorChain } from "../../src/platform/auth/request-authenticator.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const sessionContext: AuthorizationContext = {
  userId: "admin-1",
  organizationId: "org-1",
  wabaId: "waba-1",
  senderId: "sender-1",
  roles: ["ADMIN"],
};

describe("RequestAuthenticatorChain", () => {
  it("prefers the admin session cookie over API-key authentication", async () => {
    let apiKeyCalls = 0;
    const authenticator = new RequestAuthenticatorChain({
      session: { authenticate: async () => sessionContext },
      apiKey: { authenticate: async () => { apiKeyCalls += 1; return { ...sessionContext, roles: ["API_USER"] }; } },
    });

    await expect(
      authenticator.authenticate(new Request("http://localhost", { headers: { cookie: "wgw_session=admin-session", authorization: "Bearer api-key" } })),
    ).resolves.toEqual(sessionContext);
    expect(apiKeyCalls).toBe(0);
  });

  it("uses API-key authentication when no session cookie is present", async () => {
    const authenticator = new RequestAuthenticatorChain({
      session: { authenticate: async () => { throw new Error("not expected"); } },
      apiKey: { authenticate: async () => sessionContext },
    });

    await expect(
      authenticator.authenticate(new Request("http://localhost", { headers: { authorization: "Bearer api-key" } })),
    ).resolves.toEqual(sessionContext);
  });
});
