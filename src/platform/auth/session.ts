import type { RequestAuthenticator } from "../../api/v1/router.js";
import type { AuthorizationContext } from "./rbac.js";

export type SessionRecord = {
  context: AuthorizationContext;
  expiresAt: Date;
  revokedAt?: Date;
};

export interface SessionStore {
  findByToken(token: string): Promise<SessionRecord | null>;
}

export class SessionAuthenticator implements RequestAuthenticator {
  constructor(private readonly store: SessionStore) {}

  async authenticate(request: Request): Promise<AuthorizationContext> {
    const token = sessionToken(request.headers.get("cookie"));
    if (!token) throw new Error("Authentication required.");

    const session = await this.store.findByToken(token);
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      throw new Error("Authentication failed.");
    }

    return session.context;
  }
}

function sessionToken(cookie: string | null): string | undefined {
  return cookie
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith("wgw_session="))
    ?.slice("wgw_session=".length);
}
