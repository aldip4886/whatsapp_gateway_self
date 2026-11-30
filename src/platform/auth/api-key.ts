import { createHash, timingSafeEqual } from "node:crypto";
import type { AuthorizationContext } from "./rbac.js";
import type { RequestAuthenticator } from "../../api/v1/router.js";

export type ApiKeyRecord = { hash: string; context: AuthorizationContext; revokedAt?: Date };

export interface ApiKeyStore {
  findByHash(hash: string): Promise<ApiKeyRecord | null>;
}

export function hashApiKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export class ApiKeyAuthenticator implements RequestAuthenticator {
  constructor(private readonly store: ApiKeyStore) {}

  async authenticate(request: Request): Promise<AuthorizationContext> {
    const header = request.headers.get("authorization");
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    if (!token) throw new Error("Authentication required.");

    const hash = hashApiKey(token);
    const record = await this.store.findByHash(hash);
    if (!record || record.revokedAt || !safeEqual(hash, record.hash)) throw new Error("Authentication failed.");
    return record.context;
  }
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
