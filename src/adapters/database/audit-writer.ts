import type { AuditWriter, PlatformAuditEvent } from "../../platform/audit.js";
import type { DatabaseClient } from "./prisma-client.js";
import type { Prisma } from "@prisma/client";

export class PrismaAuditWriter implements AuditWriter {
  constructor(private readonly database: DatabaseClient) {}

  async record(event: PlatformAuditEvent): Promise<void> {
    await this.database.auditLog.create({
      data: {
        organizationId: event.organizationId,
        type: event.type,
        payload: event.payload as Prisma.InputJsonObject,
      },
    });
  }
}
