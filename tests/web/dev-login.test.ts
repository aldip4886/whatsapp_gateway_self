import { describe, expect, it } from "vitest";
import { devLoginDecision, DEV_SESSION_MAX_AGE_SECONDS } from "../../apps/web/lib/dev-login.js";

const token = "a".repeat(64);
const enabled = { nodeEnv: "development", flag: "1", host: "localhost:3001", token };

describe("dev login", () => {
  it("sets an HttpOnly session cookie for a local development request", () => {
    const decision = devLoginDecision(enabled);
    expect(decision).toEqual({ kind: "login", cookie: `wgw_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DEV_SESSION_MAX_AGE_SECONDS}` });
  });

  it("accepts the loopback host names", () => {
    for (const host of ["localhost", "127.0.0.1:3001", "[::1]:3001"]) {
      expect(devLoginDecision({ ...enabled, host }).kind).toBe("login");
    }
  });

  it("is disabled outside development", () => {
    expect(devLoginDecision({ ...enabled, nodeEnv: "production" })).toEqual({ kind: "disabled" });
    expect(devLoginDecision({ ...enabled, nodeEnv: undefined })).toEqual({ kind: "disabled" });
  });

  it("is disabled unless DEV_LOGIN=1 is set explicitly", () => {
    expect(devLoginDecision({ ...enabled, flag: undefined })).toEqual({ kind: "disabled" });
    expect(devLoginDecision({ ...enabled, flag: "true" })).toEqual({ kind: "disabled" });
  });

  it("is disabled for a non-loopback host, such as a LAN address or a tunnel", () => {
    for (const host of ["192.168.1.23:3001", "abc.ngrok-free.app", "localhost.evil.test", null]) {
      expect(devLoginDecision({ ...enabled, host })).toEqual({ kind: "disabled" });
    }
  });

  it("asks for the seed when the session file is missing or malformed", () => {
    expect(devLoginDecision({ ...enabled, token: undefined })).toEqual({ kind: "missing-session" });
    expect(devLoginDecision({ ...enabled, token: "not-a-token; Path=/evil" })).toEqual({ kind: "missing-session" });
  });

  it("ignores surrounding whitespace in the session file", () => {
    expect(devLoginDecision({ ...enabled, token: `${token}\r\n` }).kind).toBe("login");
  });
});
