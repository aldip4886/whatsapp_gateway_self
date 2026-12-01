import { describe, expect, it } from "vitest";
import { SessionAuthenticator } from "../../src/platform/auth/session.js";

describe("SessionAuthenticator", () => {
  it("authenticates an active admin session and preserves its organization and sender context", async () => {
    const authenticator = new SessionAuthenticator({
      findByToken: async (token) => token === "session-token"
        ? {
            context: {
              userId: "user-1",
              organizationId: "org-1",
              wabaId: "waba-1",
              senderId: "sender-1",
              roles: ["ADMIN"],
            },
            expiresAt: new Date("2026-12-31T00:00:00.000Z"),
          }
        : null,
    });

    await expect(
      authenticator.authenticate(new Request("http://localhost", { headers: { cookie: "wgw_session=session-token" } })),
    ).resolves.toEqual({
      userId: "user-1",
      organizationId: "org-1",
      wabaId: "waba-1",
      senderId: "sender-1",
      roles: ["ADMIN"],
    });
  });

  it("rejects missing, expired, and revoked sessions", async () => {
    const authenticator = new SessionAuthenticator({
      findByToken: async () => ({
        context: {
          userId: "user-1",
          organizationId: "org-1",
          wabaId: "waba-1",
          senderId: "sender-1",
          roles: ["ADMIN"],
        },
        expiresAt: new Date("2026-01-01T00:00:00.000Z"),
        revokedAt: new Date("2026-01-01T00:00:00.000Z"),
      }),
    });

    await expect(authenticator.authenticate(new Request("http://localhost"))).rejects.toThrow("Authentication required");
    await expect(
      authenticator.authenticate(new Request("http://localhost", { headers: { cookie: "wgw_session=expired" } })),
    ).rejects.toThrow("Authentication failed");
  });
});
