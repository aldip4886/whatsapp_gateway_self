import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { IdentityRejectedError, type IdentityProvider, type VerifiedIdentity } from "../../modules/team/domain/sign-in.js";

const AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const TIMEOUT_MS = 10_000;

export type GoogleSignInConfig = { clientId: string; clientSecret: string; redirectUrl: string };

type Options = GoogleSignInConfig & {
  transport?: (url: string, init: RequestInit) => Promise<Response>;
  keys?: JWTVerifyGetKey;
};

/** Google as an OpenID Connect provider. Errors never contain the code, the tokens or the client secret. */
export class GoogleIdentityProvider implements IdentityProvider {
  private readonly keys: JWTVerifyGetKey;

  constructor(private readonly options: Options) {
    this.keys = options.keys ?? createRemoteJWKSet(new URL(KEYS_URL), { timeoutDuration: TIMEOUT_MS });
  }

  authorizationUrl({ state, nonce, codeChallenge }: { state: string; nonce: string; codeChallenge: string }): string {
    const url = new URL(AUTHORIZATION_URL);
    url.search = new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUrl,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    }).toString();
    return url.toString();
  }

  async identify({ code, codeVerifier, nonce }: { code: string; codeVerifier: string; nonce: string }): Promise<VerifiedIdentity> {
    const claims = await this.verify(await this.requestIdToken(code, codeVerifier));
    const isForThisClient = claims.azp === undefined || claims.azp === this.options.clientId;
    if (claims.nonce !== nonce || !isForThisClient || !claims.sub || typeof claims.email !== "string") {
      throw new IdentityRejectedError("id_token_claims_do_not_match");
    }
    return {
      subject: claims.sub,
      email: claims.email,
      emailVerified: claims.email_verified === true,
      name: typeof claims.name === "string" && claims.name.trim() ? claims.name.trim() : null,
    };
  }

  private async requestIdToken(code: string, codeVerifier: string): Promise<string> {
    const { clientId, clientSecret, redirectUrl, transport = fetch } = this.options;
    const response = await transport(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: codeVerifier,
        grant_type: "authorization_code",
        redirect_uri: redirectUrl,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await response.json().catch(() => undefined) as { id_token?: unknown; error?: unknown } | undefined;
    if (body?.error === "invalid_grant") throw new IdentityRejectedError("authorization_code_refused");
    if (!response.ok) throw new Error(`Google token request failed with status ${response.status}${errorCode(body?.error)}.`);
    if (typeof body?.id_token !== "string") throw new Error("Google token response has no ID token.");
    return body.id_token;
  }

  private async verify(idToken: string): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(idToken, this.keys, {
        algorithms: ["RS256"],
        issuer: ISSUERS,
        audience: this.options.clientId,
        requiredClaims: ["sub", "exp", "iat", "nonce"],
        clockTolerance: 30,
      });
      return payload;
    } catch (error) {
      if (isInvalidToken(error)) throw new IdentityRejectedError(`id_token_invalid:${error.code}`);
      throw new Error(`Google signing keys could not be read (${error instanceof Error ? error.name : "unknown error"}).`);
    }
  }
}

/** Google's own error code, such as `invalid_client`; anything unexpected is left out. */
function errorCode(value: unknown): string {
  return typeof value === "string" && /^[a-z_]{1,40}$/.test(value) ? ` (${value})` : "";
}

function isInvalidToken(error: unknown): error is errors.JOSEError {
  return [
    errors.JWTClaimValidationFailed,
    errors.JWTExpired,
    errors.JWTInvalid,
    errors.JWSInvalid,
    errors.JWSSignatureVerificationFailed,
    errors.JOSEAlgNotAllowed,
    errors.JOSENotSupported,
    errors.JWKSNoMatchingKey,
  ].some((type) => error instanceof type);
}
