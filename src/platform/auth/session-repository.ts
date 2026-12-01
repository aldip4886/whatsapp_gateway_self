import { createHash } from "node:crypto";
import type { PlatformRole } from "./rbac.js";
import type { SessionRecord, SessionStore } from "./session.js";

type AdminSessionClient = {
  findUnique(input: { where: { tokenHash: string } }): Promise<{
    userId: string;
    organizationId: string;
    wabaId: string;
    senderId: string;
    roles: unknown;
    expiresAt: Date;
    revokedAt: Date | null;
  } | null>;
};

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export class PrismaSessionStore implements SessionStore {
  constructor(private readonly database: { adminSession: AdminSessionClient }) {}

  async findByToken(token: string): Promise<SessionRecord | null> {
    const record = await this.database.adminSession.findUnique({ where: { tokenHash: hashSessionToken(token) } });
    if (!record) return null;

    return {
      context: {
        userId: record.userId,
        organizationId: record.organizationId,
        wabaId: record.wabaId,
        senderId: record.senderId,
        roles: parseRoles(record.roles),
      },
      expiresAt: record.expiresAt,
      ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
    };
  }
}

function parseRoles(value: unknown): readonly PlatformRole[] {
  const validRoles: readonly PlatformRole[] = ["SUPER_ADMIN", "ADMIN", "CAMPAIGN_MANAGER", "ANALYST", "API_USER"];
  if (!Array.isArray(value) || value.some((role) => typeof role !== "string" || !validRoles.includes(role as PlatformRole))) {
    throw new Error("Invalid session roles.");
  }
  return value as PlatformRole[];
}
