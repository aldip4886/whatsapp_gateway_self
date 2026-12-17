import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignInService, SESSION_LIFETIME_MS } from "../../src/modules/team/application/sign-in-service.js";
import { IdentityRejectedError, type IdentityProvider, type OpenSessionInput, type OpenSessionResult, type SignInAttempt, type SignInStore } from "../../src/modules/team/domain/sign-in.js";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const identity = { subject: "google-1", email: "ani@example.com", emailVerified: true, name: "Ani" };

function harness(options: { identify?: IdentityProvider["identify"]; open?: OpenSessionResult } = {}) {
  let now = new Date("2026-12-17T03:00:00.000Z");
  const attempts = new Map<string, SignInAttempt>();
  const sessions: OpenSessionInput[] = [];
  const challenges: string[] = [];
  const store: SignInStore = {
    saveAttempt: async (attempt) => { attempts.set(attempt.stateHash, attempt); },
    takeAttempt: async (stateHash, at) => {
      const attempt = attempts.get(stateHash);
      attempts.delete(stateHash);
      return attempt && attempt.expiresAt > at ? attempt : null;
    },
    openSession: async (input) => { sessions.push(input); return options.open ?? { kind: "opened" }; },
    closeSession: vi.fn(async () => undefined),
  };
  const identify = vi.fn(options.identify ?? (async () => identity));
  const provider: IdentityProvider = {
    authorizationUrl: ({ state, codeChallenge }) => { challenges.push(codeChallenge); return `https://google.example/?state=${state}`; },
    identify,
  };
  const service = new SignInService({ provider, store, now: () => now, preferredSenderId: "sender-1" });
  return { service, store, attempts, sessions, identify, challenges, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

describe("SignInService", () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { error = vi.spyOn(console, "error").mockImplementation(() => undefined); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("signs in with the nonce and verifier of the same attempt and stores only hashes", async () => {
    const { service, attempts, sessions, identify, challenges } = harness();
    const { state, url } = await service.start();
    expect(url).toContain(state);
    const attempt = attempts.get(sha256(state))!;
    expect(challenges).toEqual([createHash("sha256").update(attempt.codeVerifier).digest("base64url")]);

    const result = await service.finish({ state, browserState: state, code: "code-1" });

    expect(identify).toHaveBeenCalledWith({ code: "code-1", codeVerifier: attempt.codeVerifier, nonce: attempt.nonce });
    if (result.kind !== "signed-in") throw new Error(result.kind);
    expect(result.token).toMatch(/^[a-f0-9]{64}$/);
    expect(sessions).toEqual([{ identity, tokenHash: sha256(result.token), now: new Date("2026-12-17T03:00:00.000Z"), expiresAt: result.expiresAt, preferredSenderId: "sender-1" }]);
    expect(result.expiresAt.getTime()).toBe(Date.parse("2026-12-17T03:00:00.000Z") + SESSION_LIFETIME_MS);
  });

  it("uses fresh random values for every attempt", async () => {
    const { service, attempts } = harness();
    await Promise.all(Array.from({ length: 20 }, () => service.start()));
    const all = [...attempts.values()];
    expect(new Set(all.flatMap(({ stateHash, nonce, codeVerifier }) => [stateHash, nonce, codeVerifier])).size).toBe(60);
    expect(all.every(({ codeVerifier }) => /^[\w-]{43,128}$/.test(codeVerifier))).toBe(true);
  });

  it("refuses a callback from another browser, a replay, an unknown state and a late one", async () => {
    const { service, identify, advance } = harness();
    const first = await service.start();
    const second = await service.start();
    await expect(service.finish({ state: first.state, browserState: second.state, code: "c" })).resolves.toEqual({ kind: "expired" });
    await expect(service.finish({ state: first.state, code: "c" })).resolves.toEqual({ kind: "expired" });
    await expect(service.finish({ state: "forged", browserState: "forged", code: "c" })).resolves.toEqual({ kind: "expired" });
    await expect(service.finish({ browserState: first.state, code: "c" })).resolves.toEqual({ kind: "expired" });
    expect(identify).not.toHaveBeenCalled();

    await service.finish({ state: first.state, browserState: first.state, code: "c" });
    await expect(service.finish({ state: first.state, browserState: first.state, code: "c" })).resolves.toEqual({ kind: "expired" });
    expect(identify).toHaveBeenCalledOnce();

    advance(10 * 60_000 + 1);
    await expect(service.finish({ state: second.state, browserState: second.state, code: "c" })).resolves.toEqual({ kind: "expired" });
  });

  it("answers every refusal alike, whether the account is unknown, deactivated or unverified", async () => {
    const attempts = [
      harness({ open: { kind: "refused", reason: "not_invited" } }),
      harness({ open: { kind: "refused", reason: "deactivated" } }),
      harness({ identify: async () => ({ ...identity, emailVerified: false }) }),
      harness({ identify: async () => { throw new IdentityRejectedError("bad token"); } }),
    ];
    for (const { service } of attempts) {
      const { state } = await service.start();
      await expect(service.finish({ state, browserState: state, code: "c" })).resolves.toEqual({ kind: "refused" });
    }
    expect(attempts[2]!.sessions).toEqual([]);
  });

  it("reports a failure at Google without logging who signed in", async () => {
    const { service } = harness({ identify: async () => { throw new Error("Google token request failed with status 503."); } });
    const { state } = await service.start();
    await expect(service.finish({ state, browserState: state, code: "secret-code" })).resolves.toEqual({ kind: "unavailable" });
    expect(JSON.stringify(error.mock.calls)).toContain("google_sign_in_failed");
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/secret-code|ani@/);
  });

  it("says that the gateway is not ready when there is no sender to work with", async () => {
    const { service } = harness({ open: { kind: "refused", reason: "no_sender" } });
    const { state } = await service.start();
    await expect(service.finish({ state, browserState: state, code: "c" })).resolves.toEqual({ kind: "unavailable" });
  });

  it("signs out by revoking the session in the store", async () => {
    const { service, store } = harness();
    await service.signOut("token-1");
    expect(store.closeSession).toHaveBeenCalledWith(sha256("token-1"), expect.any(Date));
  });
});
