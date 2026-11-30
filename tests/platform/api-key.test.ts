import { describe, expect, it } from "vitest";
import { ApiKeyAuthenticator, hashApiKey } from "../../src/platform/auth/api-key.js";

describe("ApiKeyAuthenticator", () => {
  it("authenticates a bearer token using only its stored hash", async () => {
    const token = "test-token-123";
    const authenticator = new ApiKeyAuthenticator({
      findByHash: async (hash) => hash === hashApiKey(token) ? { hash, context: { userId: "user-1", organizationId: "org-1", roles: ["API_USER"] } } : null,
    });

    await expect(authenticator.authenticate(new Request("http://localhost", { headers: { authorization: `Bearer ${token}` } }))).resolves.toMatchObject({ userId: "user-1" });
  });

  it("rejects missing, wrong, and revoked tokens", async () => {
    const authenticator = new ApiKeyAuthenticator({ findByHash: async () => ({ hash: hashApiKey("right"), revokedAt: new Date(), context: { userId: "user-1", organizationId: "org-1", roles: ["API_USER"] } }) });
    await expect(authenticator.authenticate(new Request("http://localhost"))).rejects.toThrow("Authentication required");
    await expect(authenticator.authenticate(new Request("http://localhost", { headers: { authorization: "Bearer wrong" } }))).rejects.toThrow("Authentication failed");
  });
});
