import { describe, expect, it } from "vitest";
import { hashSessionToken, PrismaSessionStore } from "../../src/platform/auth/session-repository.js";

describe("PrismaSessionStore", () => {
  it("looks up a session by token hash and returns its authorization context", async () => {
    const token = "admin-session-token";
    let requestedHash: string | undefined;
    const store = new PrismaSessionStore({
      adminSession: {
        findUnique: async ({ where }: { where: { tokenHash: string } }) => {
          requestedHash = where.tokenHash;
          return {
            userId: "user-1",
            organizationId: "org-1",
            wabaId: "waba-1",
            senderId: "sender-1",
            roles: ["ADMIN"],
            expiresAt: new Date("2026-12-31T00:00:00.000Z"),
            revokedAt: null,
          };
        },
      },
    });

    await expect(store.findByToken(token)).resolves.toEqual({
      context: {
        userId: "user-1",
        organizationId: "org-1",
        wabaId: "waba-1",
        senderId: "sender-1",
        roles: ["ADMIN"],
      },
      expiresAt: new Date("2026-12-31T00:00:00.000Z"),
    });
    expect(requestedHash).toBe(hashSessionToken(token));
  });
});
