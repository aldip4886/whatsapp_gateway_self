import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { IdentityRejectedError, type IdentityProvider, type SignInStore, type VerifiedIdentity } from "../domain/sign-in.js";

/** How long a member may take at Google before the attempt lapses. */
export const ATTEMPT_LIFETIME_MS = 10 * 60 * 1_000;
/** One working day; signing in again takes one click. */
export const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1_000;

/**
 * `refused` covers every account problem alike, so the answer does not reveal
 * whether an account exists. `expired`: start again. `unavailable`: Google or
 * this gateway's setup failed.
 */
export type SignInOutcome = { kind: "signed-in"; token: string; expiresAt: Date } | { kind: "refused" | "expired" | "unavailable" };

export type SignInServiceDependencies = {
  provider: IdentityProvider;
  store: SignInStore;
  now?: () => Date;
  preferredSenderId?: string;
};

function sha256(value: string, encoding: "hex" | "base64url" = "hex"): string {
  return createHash("sha256").update(value).digest(encoding);
}

function isSame(left: string, right: string): boolean {
  return timingSafeEqual(Buffer.from(sha256(left)), Buffer.from(sha256(right)));
}

/** Signs members in with an external identity (ADR 0004): authorization code flow with PKCE, state and nonce. */
export class SignInService {
  constructor(private readonly dependencies: SignInServiceDependencies) {}

  async start(): Promise<{ url: string; state: string }> {
    const [state, nonce, codeVerifier] = [randomBytes(32), randomBytes(32), randomBytes(32)].map((bytes) => bytes.toString("base64url")) as [string, string, string];
    const now = this.now();
    await this.dependencies.store.saveAttempt({ stateHash: sha256(state), nonce, codeVerifier, expiresAt: new Date(now.getTime() + ATTEMPT_LIFETIME_MS) }, now);
    return { state, url: this.dependencies.provider.authorizationUrl({ state, nonce, codeChallenge: sha256(codeVerifier, "base64url") }) };
  }

  /** `browserState` comes from the cookie set at the start, so another person's callback link cannot be used. */
  async finish(input: { state?: string; browserState?: string; code: string }): Promise<SignInOutcome> {
    const { state, browserState, code } = input;
    if (!state || !browserState || !isSame(state, browserState)) return { kind: "expired" };
    const now = this.now();
    const attempt = await this.dependencies.store.takeAttempt(sha256(state), now);
    if (!attempt) return { kind: "expired" };

    const identity = await this.identify(code, attempt);
    if (typeof identity === "string") return { kind: identity };
    if (!identity.emailVerified) return refused("email_not_verified");

    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
    const { preferredSenderId } = this.dependencies;
    const result = await this.dependencies.store.openSession({
      identity,
      tokenHash: sha256(token),
      now,
      expiresAt,
      ...(preferredSenderId ? { preferredSenderId } : {}),
    });
    if (result.kind === "opened") return { kind: "signed-in", token, expiresAt };
    if (result.reason === "no_sender") {
      console.error(JSON.stringify({ event: "google_sign_in_failed", reason: "no_active_sender" }));
      return { kind: "unavailable" };
    }
    return refused(result.reason);
  }

  async signOut(token: string): Promise<void> {
    await this.dependencies.store.closeSession(sha256(token), this.now());
  }

  private now(): Date {
    return this.dependencies.now?.() ?? new Date();
  }

  private async identify(code: string, { nonce, codeVerifier }: { nonce: string; codeVerifier: string }): Promise<VerifiedIdentity | "refused" | "unavailable"> {
    try {
      return await this.dependencies.provider.identify({ code, codeVerifier, nonce });
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown";
      if (error instanceof IdentityRejectedError) return refused(message).kind;
      console.error(JSON.stringify({ event: "google_sign_in_failed", reason: message }));
      return "unavailable";
    }
  }
}

/** The reason goes to the log only, without the account. */
function refused(reason: string): { kind: "refused" } {
  console.warn(JSON.stringify({ event: "google_sign_in_refused", reason }));
  return { kind: "refused" };
}
