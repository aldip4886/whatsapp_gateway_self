import { describe, expect, it, vi } from "vitest";
import { TeamService } from "../../src/modules/team/application/team-service.js";
import type { Member, TeamRepository } from "../../src/modules/team/domain/member.js";
import { PLATFORM_ROLES, can, permissionsOf, type AuthorizationContext, type PlatformRole } from "../../src/platform/auth/rbac.js";

const memberId = "00000000-0000-4000-8000-0000000000aa";
const member: Member = { id: memberId, email: "ani@example.com", name: "Ani", role: "AGENT", status: "ACTIVE", invitedAt: new Date(0), lastSignInAt: null };
const context = (...roles: PlatformRole[]): AuthorizationContext => ({ userId: "admin-1", organizationId: "org-1", roles });

function repository(overrides: Partial<TeamRepository> = {}) {
  return {
    list: vi.fn(async () => [member]),
    find: vi.fn(async () => member),
    invite: vi.fn(async () => ({ kind: "invited" as const, member })),
    changeRole: vi.fn(async () => ({ kind: "changed" as const, member })),
    deactivate: vi.fn(async () => ({ kind: "changed" as const, member })),
    ...overrides,
  } satisfies TeamRepository;
}

describe("TeamService", () => {
  it("lets only administrators see and change the team", async () => {
    const service = new TeamService(repository());
    const actions = (who: AuthorizationContext) => [
      () => service.list(who),
      () => service.invite(who, { email: "budi@example.com", role: "AGENT" }),
      () => service.changeRole(who, memberId, "ANALYST"),
      () => service.deactivate(who, memberId),
    ];
    for (const role of PLATFORM_ROLES) {
      for (const action of actions(context(role))) {
        if (role === "ADMIN" || role === "SUPER_ADMIN") await expect(action()).resolves.toBeDefined();
        else await expect(action()).rejects.toThrow("Permission denied: admin:write");
      }
    }
  });

  it("invites a normalized email to the administrator's organization", async () => {
    const store = repository();
    await new TeamService(store).invite(context("ADMIN"), { email: "  Budi@Example.COM ", role: "CAMPAIGN_MANAGER" });
    expect(store.invite).toHaveBeenCalledWith({ organizationId: "org-1", email: "budi@example.com", role: "CAMPAIGN_MANAGER", actorId: "admin-1" });
  });

  it("refuses malformed emails, roles a member cannot have, and a second invitation", async () => {
    const service = new TeamService(repository({ invite: async () => ({ kind: "exists" }) }));
    for (const email of ["", "budi", "budi@", "a b@example.com", `${"a".repeat(250)}@example.com`]) {
      await expect(service.invite(context("ADMIN"), { email, role: "AGENT" })).rejects.toThrow("Invalid email");
    }
    for (const role of ["SUPER_ADMIN", "API_USER", "agent", ""]) {
      await expect(service.invite(context("ADMIN"), { email: "budi@example.com", role })).rejects.toThrow("Invalid role");
      await expect(service.changeRole(context("ADMIN"), memberId, role)).rejects.toThrow("Invalid role");
    }
    await expect(service.invite(context("ADMIN"), { email: "budi@example.com", role: "AGENT" })).rejects.toThrow("already");
  });

  it("explains an unknown member and the last administrator", async () => {
    const missing = new TeamService(repository({ changeRole: async () => ({ kind: "not_found" }) }));
    await expect(missing.changeRole(context("ADMIN"), memberId, "AGENT")).rejects.toThrow("not found");
    await expect(missing.deactivate(context("ADMIN"), "not-a-uuid")).rejects.toThrow("not found");
    const last = new TeamService(repository({ changeRole: async () => ({ kind: "last_admin" }), deactivate: async () => ({ kind: "last_admin" }) }));
    await expect(last.changeRole(context("ADMIN"), memberId, "AGENT")).rejects.toThrow("last active administrator");
    await expect(last.deactivate(context("ADMIN"), memberId)).rejects.toThrow("last active administrator");
  });

  it("describes the signed-in user, also when the session belongs to no member", async () => {
    await expect(new TeamService(repository()).describe({ ...context("AGENT"), userId: memberId })).resolves.toEqual({
      member: { id: memberId, email: "ani@example.com", name: "Ani" }, roles: ["AGENT"], permissions: ["conversation:read", "conversation:write", "conversation:assign"],
    });
    await expect(new TeamService(repository({ find: async () => null })).describe(context("ANALYST"))).resolves.toMatchObject({ member: null, roles: ["ANALYST"] });
  });
});

describe("role permissions", () => {
  it("are exactly these for every role", () => {
    const everything = ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read", "operations:read", "conversation:read", "conversation:write", "conversation:assign", "admin:write"];
    const expected: Record<PlatformRole, readonly string[]> = {
      SUPER_ADMIN: everything,
      ADMIN: everything,
      CAMPAIGN_MANAGER: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read", "contact:write", "template:read", "template:write", "analytics:read"],
      ANALYST: ["campaign:read", "contact:read", "template:read", "analytics:read"],
      AGENT: ["conversation:read", "conversation:write", "conversation:assign"],
      API_USER: ["campaign:read", "campaign:write", "campaign:dispatch", "contact:read"],
    };
    for (const role of PLATFORM_ROLES) expect([...permissionsOf(context(role))].sort()).toEqual([...expected[role]].sort());
    expect(PLATFORM_ROLES).toHaveLength(6);
    for (const permission of ["campaign:read", "contact:read", "template:read", "analytics:read", "operations:read", "admin:write"] as const) {
      expect(can(context("AGENT"), permission)).toBe(false);
    }
  });
});
