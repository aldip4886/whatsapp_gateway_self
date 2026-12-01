import { describe, expect, it } from "vitest";
import { can, requirePermission, type AuthorizationContext } from "../../src/platform/auth/rbac.js";

const analyst: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["ANALYST"] };

describe("RBAC", () => {
  it("allows analysts to read analytics but not dispatch campaigns", () => {
    expect(can(analyst, "analytics:read")).toBe(true);
    expect(can(analyst, "campaign:dispatch")).toBe(false);
  });

  it("limits queue operations visibility to administrators", () => {
    const admin: AuthorizationContext = { ...analyst, roles: ["ADMIN"] };
    expect(can(admin, "operations:read")).toBe(true);
    expect(can(analyst, "operations:read")).toBe(false);
  });

  it("throws a consistent authorization error", () => {
    expect(() => requirePermission(analyst, "campaign:dispatch")).toThrow("Permission denied: campaign:dispatch");
  });
});
