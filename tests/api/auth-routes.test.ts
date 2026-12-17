import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { createApiServer } from "../../src/api/server.js";
import { handleApiRequest, type ApiDependencies } from "../../src/api/v1/router.js";
import type { SignInOutcome } from "../../src/modules/team/application/sign-in-service.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";

const token = "a".repeat(64);
const admin: AuthorizationContext = { userId: "user-1", organizationId: "org-1", roles: ["ADMIN"] };

function dependencies(outcome: SignInOutcome = { kind: "signed-in", token, expiresAt: new Date(Date.now() + 3_600_000) }, options: { secure?: boolean; allow?: boolean } = {}) {
  const service = {
    start: vi.fn(async () => ({ url: "https://accounts.google.com/o/oauth2/v2/auth?state=state-1", state: "state-1" })),
    finish: vi.fn(async () => outcome),
    signOut: vi.fn(async () => undefined),
  };
  const allow = vi.fn(async () => options.allow ?? true);
  const authenticate = vi.fn(async () => { throw new Error("Authentication required."); });
  const api = {
    authenticator: { authenticate }, campaigns: {} as never, contacts: {} as never,
    signIn: { service, secureCookies: options.secure ?? true, limiter: { allow } },
  } satisfies ApiDependencies;
  return { api, service, allow, authenticate };
}
const call = (api: ApiDependencies, path: string, init: RequestInit = {}) => handleApiRequest(new Request(`http://localhost/api/v1/auth${path}`, init), api);

describe("sign-in routes", () => {
  it("sends the browser to Google and binds the attempt to it", async () => {
    const { api, authenticate } = dependencies();
    const response = await call(api, "/google/start");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://accounts.google.com/o/oauth2/v2/auth?state=state-1");
    expect(response.headers.getSetCookie()).toEqual(["wgw_sign_in=state-1; Path=/api/v1/auth/google; HttpOnly; SameSite=Lax; Max-Age=600; Secure"]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("sets the session cookie after a successful callback", async () => {
    const { api, service } = dependencies();
    const response = await call(api, "/google/callback?state=state-1&code=code-1", { headers: { cookie: "other=1; wgw_sign_in=state-1" } });
    expect(service.finish).toHaveBeenCalledWith({ state: "state-1", browserState: "state-1", code: "code-1" });
    expect(response.headers.get("location")).toBe("/");
    const [session, attempt] = response.headers.getSetCookie();
    expect(session).toMatch(new RegExp(`^wgw_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3(600|599); Secure$`));
    expect(attempt).toMatch(/^wgw_sign_in=; .*Max-Age=0/);
  });

  it("leaves out Secure only for local http", async () => {
    const { api } = dependencies(undefined, { secure: false });
    expect((await call(api, "/google/start")).headers.getSetCookie()[0]).not.toContain("Secure");
  });

  it("returns to the sign-in page with a reason that does not describe the account", async () => {
    for (const kind of ["refused", "expired", "unavailable"] as const) {
      const response = await call(dependencies({ kind }).api, "/google/callback?state=s&code=c");
      expect(response.headers.get("location")).toBe(`/login?error=${kind}`);
      expect(response.headers.getSetCookie().join()).not.toContain("wgw_session=");
    }
    const { api, service } = dependencies();
    expect((await call(api, "/google/callback?error=access_denied&state=s")).headers.get("location")).toBe("/login?error=cancelled");
    expect((await call(api, "/google/callback?state=s")).headers.get("location")).toBe("/login?error=expired");
    expect(service.finish).not.toHaveBeenCalled();
  });

  it("limits attempts per client and in total", async () => {
    const { api, allow, service } = dependencies(undefined, { allow: false });
    const response = await call(api, "/google/start", { headers: { "x-client-address": "203.0.113.9" } });
    expect(response.headers.get("location")).toBe("/login?error=busy");
    expect(allow).toHaveBeenCalledWith("203.0.113.9");
    expect(service.start).not.toHaveBeenCalled();
  });

  it("says so when Google sign-in is not configured", async () => {
    const { signIn: _none, ...api } = dependencies().api;
    expect((await call(api, "/google/start")).headers.get("location")).toBe("/login?error=not-configured");
  });

  it("signs out and clears the cookie, also without a valid session", async () => {
    const { api, service } = dependencies();
    const response = await call(api, "/sign-out", { method: "POST", headers: { cookie: `wgw_session=${token}` } });
    expect(response.status).toBe(204);
    expect(service.signOut).toHaveBeenCalledWith(token);
    expect(response.headers.getSetCookie()).toEqual(["wgw_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure"]);
    expect((await call(api, "/sign-out", { method: "POST" })).status).toBe(204);
    expect((await call(api, "/sign-out")).status).not.toBe(204);
  });
});

describe("team routes", () => {
  const team = {
    list: vi.fn(async () => []),
    invite: vi.fn(async (_context: unknown, input: unknown) => input),
    changeRole: vi.fn(async (_context: unknown, id: string, role: string) => ({ id, role })),
    deactivate: vi.fn(async (_context: unknown, id: string) => ({ id })),
    describe: vi.fn(async () => ({ member: null, roles: ["ADMIN"], permissions: [] })),
  };
  const api = { authenticator: { authenticate: async () => admin }, campaigns: {} as never, contacts: {} as never, team: team as never } satisfies ApiDependencies;
  const send = (method: string, path: string, body?: unknown) =>
    handleApiRequest(new Request(`http://localhost/api/v1${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }), api);

  it("describes the session", async () => {
    await expect((await send("GET", "/auth/session")).json()).resolves.toMatchObject({ roles: ["ADMIN"] });
  });

  it("lists, invites, changes and deactivates members", async () => {
    await expect((await send("GET", "/team")).json()).resolves.toEqual({ members: [] });
    expect((await send("POST", "/team", { email: "a@example.com", role: "AGENT", organizationId: "org-2" })).status).toBe(201);
    expect(team.invite).toHaveBeenCalledWith(admin, { email: "a@example.com", role: "AGENT" });
    expect((await send("PATCH", "/team/member-1", { role: "ANALYST" })).status).toBe(200);
    expect(team.changeRole).toHaveBeenCalledWith(admin, "member-1", "ANALYST");
    expect((await send("POST", "/team/member-1/deactivate")).status).toBe(200);
    expect(team.deactivate).toHaveBeenCalledWith(admin, "member-1");
    expect((await send("POST", "/team", { email: 1 })).status).toBe(400);
    expect((await send("PATCH", "/team/member-1", {})).status).toBe(400);
  });
});

describe("API server", () => {
  it("sends every cookie and derives the client address itself", async () => {
    const { api, allow } = dependencies();
    const server = createApiServer(api);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/auth/google`;
      const response = await fetch(`${base}/callback?state=s&code=c`, { redirect: "manual", headers: { "x-client-address": "forged" } });
      expect(response.headers.getSetCookie()).toHaveLength(2);
      expect(allow).toHaveBeenLastCalledWith("127.0.0.1");
      // Only a proxy on this machine may name the client, and only its own last entry counts.
      await fetch(`${base}/start`, { redirect: "manual", headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.9" } });
      expect(allow).toHaveBeenLastCalledWith("203.0.113.9");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
