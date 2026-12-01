import { describe, expect, it } from "vitest";
import { ApiKeyIssuer } from "../../src/platform/auth/api-key-repository.js";

describe("ApiKeyIssuer", () => {
  it("returns a token once and stores only its hash", async () => {
    let stored: Record<string, unknown> | undefined;
    let audit: Record<string, unknown> | undefined;
    const issuer = new ApiKeyIssuer({
      $transaction: async (work: (transaction: unknown) => Promise<unknown>) => work({
        apiKey: { create: async ({ data }: { data: Record<string, unknown> }) => { stored = data; return { id: "key-1" }; } },
        auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { audit = data; return {}; } },
      }),
    } as never);

    const result = await issuer.issue({ organizationId: "org-1", userId: "user-1", roles: ["API_USER"] });
    expect(result.token).toMatch(/^wgw_[a-f0-9]{64}$/);
    expect(stored?.hash).not.toBe(result.token);
    expect(stored?.roles).toEqual(["API_USER"]);
    expect(audit).toMatchObject({ type: "permission.api_key.issued", organizationId: "org-1" });
  });
});
