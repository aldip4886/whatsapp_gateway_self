import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { GoogleIdentityProvider } from "../../src/adapters/google/google-identity.js";
import { IdentityRejectedError } from "../../src/modules/team/domain/sign-in.js";

const options = { clientId: "client-1", clientSecret: "client-secret", redirectUrl: "https://gateway.example/api/v1/auth/google/callback" };
const request = { code: "code-1", codeVerifier: "verifier-1", nonce: "nonce-1" };
type Keys = Awaited<ReturnType<typeof generateKeyPair>>;

describe("GoogleIdentityProvider", () => {
  let google: Keys;
  let stranger: Keys;
  beforeAll(async () => { [google, stranger] = await Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")]); });

  async function idToken(claims: Record<string, unknown> = {}, signer: Keys = google): Promise<string> {
    const now = Math.floor(Date.now() / 1_000);
    const payload = {
      iss: "https://accounts.google.com", aud: "client-1", sub: "google-1", nonce: "nonce-1", iat: now, exp: now + 3_600,
      email: "Ani@Example.com", email_verified: true, name: "Ani", ...claims,
    };
    return new SignJWT(payload).setProtectedHeader({ alg: "RS256", kid: "key-1" }).sign(signer.privateKey);
  }
  async function provider(tokenResponse: () => Response | Promise<Response>) {
    const transport = vi.fn(async (_url: string, _init: RequestInit) => tokenResponse());
    const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(google.publicKey), kid: "key-1", alg: "RS256" }] });
    return { transport, identities: new GoogleIdentityProvider({ ...options, transport, keys }) };
  }
  const answering = async (token: string) => (await provider(() => Response.json({ id_token: token }))).identities;

  it("sends the user to Google with state, nonce and a PKCE challenge", async () => {
    const { identities } = await provider(() => Response.json({}));
    const url = new URL(identities.authorizationUrl({ state: "state-1", nonce: "nonce-1", codeChallenge: "challenge-1" }));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "client-1", redirect_uri: options.redirectUrl, response_type: "code", scope: "openid email profile",
      state: "state-1", nonce: "nonce-1", code_challenge: "challenge-1", code_challenge_method: "S256", prompt: "select_account",
    });
  });

  it("exchanges the code with the verifier and reads the verified identity", async () => {
    const token = await idToken();
    const { identities, transport } = await provider(() => Response.json({ id_token: token }));
    await expect(identities.identify(request)).resolves.toEqual({ subject: "google-1", email: "Ani@Example.com", emailVerified: true, name: "Ani" });
    const [url, init] = transport.mock.calls[0]!;
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      client_id: "client-1", client_secret: "client-secret", code: "code-1", code_verifier: "verifier-1", grant_type: "authorization_code", redirect_uri: options.redirectUrl,
    });
  });

  it("refuses tokens that are forged, expired or meant for someone else", async () => {
    const past = Math.floor(Date.now() / 1_000) - 7_200;
    const tokens = await Promise.all([
      idToken({ aud: "other-client" }),
      idToken({ iss: "https://evil.example" }),
      idToken({ exp: past }),
      idToken({ exp: undefined }),
      idToken({ nonce: "another" }),
      idToken({ nonce: undefined }),
      idToken({ sub: undefined }),
      idToken({ aud: ["client-1", "other-client"], azp: "other-client" }),
      idToken({}, stranger),
    ]);
    const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${tokens[0]!.split(".")[1]}.`;
    for (const token of [...tokens, unsigned, "garbage"]) {
      await expect((await answering(token)).identify(request)).rejects.toBeInstanceOf(IdentityRejectedError);
    }
  });

  it("reports an email as unverified unless Google says otherwise", async () => {
    for (const value of [false, undefined, "true"]) {
      await expect((await answering(await idToken({ email_verified: value }))).identify(request)).resolves.toMatchObject({ emailVerified: false });
    }
  });

  it("tells a refused code apart from a Google or configuration problem, without secrets in the error", async () => {
    const refused = (await provider(() => Response.json({ error: "invalid_grant" }, { status: 400 }))).identities;
    await expect(refused.identify(request)).rejects.toBeInstanceOf(IdentityRejectedError);
    const failures = [
      () => Response.json({ error: "invalid_client", secret: "client-secret" }, { status: 401 }),
      () => new Response("down", { status: 503 }),
      () => Promise.reject(new TypeError("fetch failed")),
      () => Response.json({}),
    ];
    for (const failure of failures) {
      const error = await (await provider(failure)).identities.identify(request).catch((caught: Error) => caught);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(IdentityRejectedError);
      expect(String(error)).not.toMatch(/client-secret|code-1|verifier-1/);
    }
  });
});
