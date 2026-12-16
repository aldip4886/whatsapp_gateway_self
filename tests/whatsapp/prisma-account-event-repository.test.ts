import { describe, expect, it, vi } from "vitest";
import type { DatabaseClient } from "../../src/adapters/database/prisma-client.js";
import { PrismaAccountEventRepository } from "../../src/adapters/database/account-event-repository.js";

describe("PrismaAccountEventRepository", () => {
  it("reads the organization's newest events and flattens the WABA provider ID", async () => {
    const occurredAt = new Date("2026-12-16T09:00:00.000Z");
    const findMany = vi.fn().mockResolvedValue([{
      id: "event-1", field: "account_update", event: "ACCOUNT_VIOLATION", details: { event: "ACCOUNT_VIOLATION" }, occurredAt,
      waba: { providerAccountId: "meta-waba-1" },
    }]);
    const repository = new PrismaAccountEventRepository({ whatsAppAccountEvent: { findMany } } as unknown as DatabaseClient);

    await expect(repository.listRecent("org-1", 10)).resolves.toEqual([{
      id: "event-1", field: "account_update", event: "ACCOUNT_VIOLATION", details: { event: "ACCOUNT_VIOLATION" }, occurredAt,
      wabaProviderAccountId: "meta-waba-1",
    }]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId: "org-1" }, take: 10 }));
  });
});
