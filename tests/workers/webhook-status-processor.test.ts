import { describe, expect, it, vi } from "vitest";
import type { DatabaseClient } from "../../src/adapters/database/prisma-client.js";
import type { MetaCloudApi } from "../../src/adapters/whatsapp/meta-cloud-api.js";
import { createWebhookStatusProcessor } from "../../src/workers/webhook-status-processor.js";

const conversations = { record: vi.fn(async () => undefined) };
const replyStatuses = { recordStatus: vi.fn(async () => false) };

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
      normalizeInboundMessages: vi.fn().mockReturnValue([]), normalizeMarketingPreferences: vi.fn().mockReturnValue([]), normalizeReplies: vi.fn().mockReturnValue([]),
      normalizeAccountEvents: vi.fn().mockReturnValue([]),
    } as unknown as MetaCloudApi;
    const processor = createWebhookStatusProcessor(provider, database, conversations, replyStatuses);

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
    const provider = { normalizeStatus: vi.fn().mockReturnValue([]), normalizeInboundMessages: vi.fn().mockReturnValue([]), normalizeMarketingPreferences: vi.fn().mockReturnValue([]), normalizeReplies: vi.fn().mockReturnValue([]), normalizeAccountEvents: vi.fn().mockReturnValue([]) } as unknown as MetaCloudApi;

    await createWebhookStatusProcessor(provider, database, conversations, replyStatuses)({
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
      normalizeInboundMessages: vi.fn().mockReturnValue([]), normalizeMarketingPreferences: vi.fn().mockReturnValue([]), normalizeReplies: vi.fn().mockReturnValue([{
        providerMessageId: "wamid.outbound",
        providerReplyId: "wamid.reply",
        occurredAt: new Date("2026-11-30T10:00:00.000Z"),
      }]),
      normalizeAccountEvents: vi.fn().mockReturnValue([]),
    } as unknown as MetaCloudApi;

    await createWebhookStatusProcessor(provider, database, conversations, replyStatuses)({ id: "webhook-2", provider: "whatsapp", payload: {}, processedAt: null });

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

  describe("account events", () => {
    const occurredAt = new Date("2026-12-16T09:00:00.000Z");
    const accountEvent = (providerAccountId: string, event: string) => ({
      providerAccountId,
      field: "account_update",
      event,
      occurredAt,
      details: { event },
    });
    const providerWith = (events: unknown[]) => ({
      normalizeStatus: vi.fn().mockReturnValue([]),
      normalizeInboundMessages: vi.fn().mockReturnValue([]), normalizeMarketingPreferences: vi.fn().mockReturnValue([]), normalizeReplies: vi.fn().mockReturnValue([]),
      normalizeAccountEvents: vi.fn().mockReturnValue(events),
    }) as unknown as MetaCloudApi;

    it("stores each account event against its registered WABA, idempotently per webhook", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const createMany = vi.fn().mockResolvedValue({ count: 2 });
      const findMany = vi.fn().mockResolvedValue([{ id: "waba-1", organizationId: "org-1", providerAccountId: "meta-waba-1" }]);
      const database = {
        whatsAppBusinessAccount: { findMany },
        whatsAppAccountEvent: { createMany },
      } as unknown as DatabaseClient;

      await createWebhookStatusProcessor(providerWith([
        accountEvent("meta-waba-1", "ACCOUNT_RESTRICTION"),
        accountEvent("meta-waba-1", "ACCOUNT_VIOLATION"),
      ]), database, conversations, replyStatuses)({ id: "webhook-3", provider: "whatsapp", payload: {}, processedAt: null });

      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { providerAccountId: { in: ["meta-waba-1"] } } }));
      expect(createMany).toHaveBeenCalledWith({
        data: [
          { organizationId: "org-1", wabaId: "waba-1", webhookEventId: "webhook-3", sequence: 0, field: "account_update", event: "ACCOUNT_RESTRICTION", details: { event: "ACCOUNT_RESTRICTION" }, occurredAt },
          { organizationId: "org-1", wabaId: "waba-1", webhookEventId: "webhook-3", sequence: 1, field: "account_update", event: "ACCOUNT_VIOLATION", details: { event: "ACCOUNT_VIOLATION" }, occurredAt },
        ],
        skipDuplicates: true,
      });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('"event":"whatsapp_account_event"'));
      warn.mockRestore();
    });

    it("logs account events for an unregistered WABA instead of failing the webhook", async () => {
      const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
      const createMany = vi.fn();
      const database = {
        whatsAppBusinessAccount: { findMany: vi.fn().mockResolvedValue([]) },
        whatsAppAccountEvent: { createMany },
      } as unknown as DatabaseClient;

      await createWebhookStatusProcessor(providerWith([accountEvent("meta-unknown", "DISABLED_UPDATE")]), database, conversations, replyStatuses)({
        id: "webhook-4", provider: "whatsapp", payload: {}, processedAt: null,
      });

      expect(createMany).not.toHaveBeenCalled();
      expect(info).toHaveBeenCalledWith(expect.stringContaining('"event":"webhook_account_event_unmatched"'));
      info.mockRestore();
    });
  });

  it("opts a contact out before reconciling anything else in the webhook", async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    const tables = {
      sender: { findUnique: vi.fn().mockResolvedValue({ id: "sender-1", organizationId: "org-1" }) },
      contact: { upsert: vi.fn().mockResolvedValue({ id: "contact-1" }) },
      consent: { createMany },
      auditLog: { create: vi.fn() },
      messageSendOutcome: { updateMany: vi.fn().mockResolvedValue({ count: 0 }), findFirst: vi.fn().mockResolvedValue(null) },
    };
    const database = { ...tables, $transaction: async (run: (transaction: unknown) => unknown) => run(tables) } as unknown as DatabaseClient;
    const occurredAt = new Date("2026-12-17T03:00:00.000Z");
    const provider = {
      normalizeInboundMessages: () => [{ providerPhoneNumberId: "phone-1", providerMessageId: "wamid.in", phoneE164: "+6281200000001", text: "STOP", occurredAt }],
      normalizeMarketingPreferences: () => [],
      normalizeStatus: () => [{ providerMessageId: "wamid.unknown", status: "SENT", occurredAt }],
      normalizeReplies: () => [],
      normalizeAccountEvents: () => [],
    } as unknown as MetaCloudApi;

    await expect(createWebhookStatusProcessor(provider, database, conversations, replyStatuses)({ id: "webhook-5", provider: "whatsapp", payload: {}, processedAt: null })).rejects.toThrow("No send outcome found yet");
    expect(createMany).toHaveBeenCalledOnce();
    expect(conversations.record).toHaveBeenCalledWith(expect.objectContaining({ id: "webhook-5" }), [expect.objectContaining({ providerMessageId: "wamid.in" })]);
  });

  it("routes the status of a reply to the conversation, not to campaigns", async () => {
    const replyId = "00000000-0000-4000-8000-0000000000aa";
    const occurredAt = new Date("2026-12-17T03:00:00.000Z");
    const marked = { providerMessageId: "wamid.1", status: "DELIVERED", occurredAt, callbackData: `reply:${replyId}` };
    const unmarked = { providerMessageId: "wamid.2", status: "READ", occurredAt };
    const recordStatus = vi.fn(async () => true);
    const updateMany = vi.fn(async () => ({ count: 0 }));
    const database = { messageSendOutcome: { updateMany, findFirst: async () => null } } as unknown as DatabaseClient;
    const provider = {
      normalizeInboundMessages: () => [], normalizeMarketingPreferences: () => [], normalizeStatus: () => [marked, unmarked], normalizeReplies: () => [], normalizeAccountEvents: () => [],
    } as unknown as MetaCloudApi;

    await createWebhookStatusProcessor(provider, database, conversations, { recordStatus })({ id: "webhook-7", provider: "whatsapp", payload: {}, processedAt: null });

    expect(recordStatus.mock.calls).toEqual([[marked, replyId], [unmarked, undefined]]);
    expect(updateMany).toHaveBeenCalledOnce();
  });

  it("stores an ordinary message instead of ignoring the webhook", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const record = vi.fn(async () => undefined);
    const message = { providerPhoneNumberId: "phone-1", providerMessageId: "wamid.in", phoneE164: "+6281200000001", text: "Terima kasih", occurredAt: new Date() };
    const provider = {
      normalizeInboundMessages: () => [message],
      normalizeMarketingPreferences: () => [],
      normalizeStatus: () => [],
      normalizeReplies: () => [],
      normalizeAccountEvents: () => [],
    } as unknown as MetaCloudApi;

    await createWebhookStatusProcessor(provider, {} as DatabaseClient, { record }, replyStatuses)({ id: "webhook-6", provider: "whatsapp", payload: {}, processedAt: null });

    expect(record).toHaveBeenCalledWith(expect.anything(), [message]);
    expect(info).not.toHaveBeenCalled();
    info.mockRestore();
  });
});
