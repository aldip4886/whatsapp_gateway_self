import { randomBytes } from "node:crypto";
import type { PlatformRole } from "./rbac.js";
import { hashApiKey, type ApiKeyRecord, type ApiKeyStore } from "./api-key.js";
import type { DatabaseClient } from "../../adapters/database/prisma-client.js";

export class PrismaApiKeyStore implements ApiKeyStore {
  constructor(private readonly database: DatabaseClient) {}

  async findByHash(hash: string): Promise<ApiKeyRecord | null> {
    const record = await this.database.apiKey.findUnique({ where: { hash } });
    if (!record) return null;
    return {
      hash: record.hash,
      ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
      context: {
        userId: record.userId,
        organizationId: record.organizationId,
        roles: record.roles as readonly PlatformRole[],
      },
    };
  }
}

export class ApiKeyIssuer {
  constructor(private readonly database: DatabaseClient) {}

  async issue(input: { organizationId: string; userId: string; roles: readonly PlatformRole[] }): Promise<{ id: string; token: string }> {
    const token = `wgw_${randomBytes(32).toString("hex")}`;
    const record = await this.database.$transaction(async (transaction) => {
      const apiKey = await transaction.apiKey.create({
        data: {
          organizationId: input.organizationId,
          userId: input.userId,
          hash: hashApiKey(token),
          roles: [...input.roles],
        },
      });
      await transaction.auditLog.create({
        data: {
          organizationId: input.organizationId,
          type: "permission.api_key.issued",
          payload: { apiKeyId: apiKey.id, userId: input.userId, roles: [...input.roles] },
        },
      });
      return apiKey;
    });
    return { id: record.id, token };
  }
}
