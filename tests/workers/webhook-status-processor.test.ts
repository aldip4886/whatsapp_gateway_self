import { describe, expect, it, vi } from "vitest";
import type { DatabaseClient } from "../../src/adapters/database/prisma-client.js";
import type { MetaCloudApi } from "../../src/adapters/whatsapp/meta-cloud-api.js";
import { createWebhookStatusProcessor } from "../../src/workers/webhook-status-processor.js";

describe("webhook status processor", () => {
  it("reconciles a normalized delivery status against its provider message ID", async () => {
    const occurredAt = new Date("2026-11-30T10:00:00.000Z");
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const findFirst = vi.fn().mockResolvedValue({ campaignId: "campaign-1" });
    const database = {
      messageSendOutcome: { updateMany, findFirst, count: vi.fn() },
      campaign: { findUnique: vi.fn().mockResolvedValue(null) },
      auditLog: { create: vi.fn() },
    } as unknown as DatabaseClient;
    const provider = {
      normalizeStatus: vi.fn().mockReturnValue([{
        providerMessageId: "wamid.1",
        status: "DELIVERED",
        occurredAt,
        callbackData: "campaign-1:recipient-1",
      }]),
      normalizeReplies: vi.fn().mockReturnValue([]),
    } as unknown as MetaCloudApi;
    const processor = createWebhookStatusProcessor(provider, database);

    await processor({ id: "webhook-1", provider: "whatsapp", payload: {}, processedAt: null });

    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: { in: expect.arrayContaining(["SENT"]) } }),
      data: expect.objectContaining({ status: "DELIVERED", providerMessageId: "wamid.1", providerStatusAt: occurredAt }),
    }));
    expect(findFirst).toHaveBeenCalled();
  });

  it("logs and safely ignores events without recognized status updates", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const database = {} as DatabaseClient;
    const provider = { normalizeStatus: vi.fn().mockReturnValue([]), normalizeReplies: vi.fn().mockReturnValue([]) } as unknown as MetaCloudApi;

    await createWebhookStatusProcessor(provider, database)({
      id: "webhook-malformed", provider: "whatsapp", payload: { entry: [null] }, processedAt: null,
    });

    expect(info).toHaveBeenCalledWith(expect.stringContaining('"reason":"no_recognized_status_updates"'));
    info.mockRestore();
  });

  it("attributes inbound replies through the provider context message ID without storing message content", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    const findFirst = vi.fn().mockResolvedValue({ organizationId: "org-1", campaignId: "campaign-1", recipientSnapshotId: "snapshot-1" });
    const database = {
      messageSendOutcome: { findFirst },
      campaignReply: { createMany },
    } as unknown as DatabaseClient;
    const provider = {
      normalizeStatus: vi.fn().mockReturnValue([]),
      normalizeReplies: vi.fn().mockReturnValue([{
        providerMessageId: "wamid.outbound",
        providerReplyId: "wamid.reply",
        occurredAt: new Date("2026-11-30T10:00:00.000Z"),
      }]),
    } as unknown as MetaCloudApi;

    await createWebhookStatusProcessor(provider, database)({ id: "webhook-2", provider: "whatsapp", payload: {}, processedAt: null });

    expect(createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        campaignId: "campaign-1",
        recipientSnapshotId: "snapshot-1",
        outboundProviderMessageId: "wamid.outbound",
        providerReplyId: "wamid.reply",
      })],
      skipDuplicates: true,
    });
  });
});
