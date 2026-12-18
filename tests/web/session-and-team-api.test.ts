import { describe, expect, it, vi } from "vitest";
import { loadSession, navigationFor, signInErrorMessage, signOut } from "../../apps/web/lib/session-api.js";
import { MEMBER_ROLES, changeMemberRole, deactivateMember, inviteMember, listMembers, teamErrorMessage } from "../../apps/web/lib/team-api.js";
import { MEMBER_ROLES as API_ROLES } from "../../src/modules/team/domain/member.js";
import { permissionsOf, type PlatformRole } from "../../src/platform/auth/rbac.js";

const answering = (body: unknown, status = 200) => vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(status === 204 ? null : JSON.stringify(body), { status }));

describe("session API client", () => {
  it("tells a missing session apart from a failing server", async () => {
    const session = { member: null, roles: ["ADMIN"], permissions: [] };
    await expect(loadSession(answering(session))).resolves.toEqual(session);
    await expect(loadSession(answering({ error: "Authentication failed." }, 401))).resolves.toBeNull();
    await expect(loadSession(answering({ error: "down" }, 500))).rejects.toThrow("down");
  });

  it("signs out with a POST", async () => {
    const fetcher = answering(null, 204);
    await signOut(fetcher);
    expect(fetcher).toHaveBeenCalledWith("/api/v1/auth/sign-out", expect.objectContaining({ method: "POST", credentials: "include" }));
  });

  it("explains every reason the API returns, and unknown ones generally", () => {
    const messages = ["refused", "expired", "cancelled", "busy", "unavailable", "not-configured"].map(signInErrorMessage);
    expect(new Set(messages).size).toBe(6);
    expect(signInErrorMessage("<script>")).toBe("Gagal masuk. Silakan coba lagi.");
    expect(signInErrorMessage(null)).toBeNull();
  });

  it("shows each role only the pages it can use", () => {
    const pages = (role: PlatformRole) => navigationFor(permissionsOf({ userId: "u", organizationId: "o", roles: [role] })).map(({ href }) => href);
    expect(pages("ADMIN")).toEqual(["/", "/inbox", "/import", "/participants", "/contacts", "/campaigns", "/segments", "/templates", "/team"]);
    expect(pages("CAMPAIGN_MANAGER")).not.toContain("/team");
    expect(pages("ANALYST")).toEqual(["/", "/contacts", "/campaigns", "/segments", "/templates"]);
    expect(pages("AGENT")).toEqual(["/inbox"]);
  });
});

describe("team API client", () => {
  it("offers exactly the roles the API accepts", () => {
    expect(MEMBER_ROLES.map(({ value }) => value)).toEqual([...API_ROLES]);
  });

  it("calls the team routes", async () => {
    const fetcher = answering({ members: [] });
    await expect(listMembers(fetcher)).resolves.toEqual([]);
    await inviteMember({ email: "a@example.com", role: "AGENT" }, fetcher);
    await changeMemberRole("member-1", "ANALYST", fetcher);
    await deactivateMember("member-1", fetcher);
    expect(fetcher.mock.calls.map(([url, init]) => [init?.method ?? "GET", url, init?.body])).toEqual([
      ["GET", "/api/v1/team", undefined],
      ["POST", "/api/v1/team", '{"email":"a@example.com","role":"AGENT"}'],
      ["PATCH", "/api/v1/team/member-1", '{"role":"ANALYST"}'],
      ["POST", "/api/v1/team/member-1/deactivate", undefined],
    ]);
  });

  it("translates the messages an administrator can act on", () => {
    expect(teamErrorMessage(new Error("The last active administrator cannot be demoted or deactivated."))).toMatch(/Administrator aktif terakhir/);
    expect(teamErrorMessage(new Error("Other"))).toBe("Other");
  });
});
