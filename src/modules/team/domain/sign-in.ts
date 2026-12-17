/** What the identity provider vouches for. It gives no access by itself. */
export type VerifiedIdentity = {
  /** The provider's stable ID of the account. */
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
};

/** The provider answered, but its answer does not prove who is signing in. */
export class IdentityRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IdentityRejectedError";
  }
}

export interface IdentityProvider {
  authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }): string;
  /** Throws IdentityRejectedError for an invalid code or token, and another error when the provider fails. */
  identify(input: { code: string; codeVerifier: string; nonce: string }): Promise<VerifiedIdentity>;
}

export type SignInAttempt = { stateHash: string; nonce: string; codeVerifier: string; expiresAt: Date };

export type OpenSessionInput = {
  identity: VerifiedIdentity;
  tokenHash: string;
  now: Date;
  expiresAt: Date;
  /** Used when it belongs to the member's organization; otherwise the oldest active sender. */
  preferredSenderId?: string;
};

export type OpenSessionResult = { kind: "opened" } | { kind: "refused"; reason: "not_invited" | "deactivated" | "no_sender" };

export interface SignInStore {
  saveAttempt(attempt: SignInAttempt, now: Date): Promise<void>;
  /** Returns an unexpired attempt once; a second call finds nothing. */
  takeAttempt(stateHash: string, now: Date): Promise<Pick<SignInAttempt, "nonce" | "codeVerifier"> | null>;
  /** Opens a session for an active member, linking the account at the first sign-in. */
  openSession(input: OpenSessionInput): Promise<OpenSessionResult>;
  closeSession(tokenHash: string, now: Date): Promise<void>;
}
