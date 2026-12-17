import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InboundMessageStore } from "../../src/modules/conversations/domain/conversation.js";
import type { NormalizedInboundMessage } from "../../src/modules/whatsapp/domain/provider.js";
import { ConversationRecorder } from "../../src/workers/conversation-recorder.js";

const webhook = { id: "webhook-1", provider: "whatsapp", payload: {}, processedAt: null };
const message: NormalizedInboundMessage = {
  providerPhoneNumberId: "phone-1",
  providerMessageId: "wamid.1",
  phoneE164: "+6281200000001",
  profileName: "Budi",
  text: "rahasia pribadi",
  content: { kind: "TEXT", providerType: "text" },
  occurredAt: new Date("2026-12-17T03:00:00.000Z"),
};

describe("ConversationRecorder", () => {
  const lines: string[] = [];
  beforeEach(() => {
    lines.length = 0;
    for (const level of ["info", "warn", "error", "log"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(" ")); });
    }
  });
  afterEach(() => { vi.restoreAllMocks(); });
  const recorder = (storeInbound: InboundMessageStore["storeInbound"]) => new ConversationRecorder({ storeInbound });

  it("stores every message of a webhook", async () => {
    const store = vi.fn(async () => "stored" as const);

    await recorder(store).record(webhook, [message, { ...message, providerMessageId: "wamid.2" }]);

    expect(store).toHaveBeenCalledTimes(2);
    expect(lines).toEqual([]);
  });

  it("logs a message it cannot place without its content or sender", async () => {
    await recorder(async () => "unknown_sender").record(webhook, [message]);
    await recorder(async () => "unidentified").record(webhook, [message]);

    expect(lines.map((line) => JSON.parse(line))).toEqual([
      { event: "webhook_message_unmatched", webhookEventId: "webhook-1", reason: "unknown_sender" },
      { event: "webhook_message_unmatched", webhookEventId: "webhook-1", reason: "unidentified" },
    ]);
  });

  it("keeps message text out of the error that the queue stores and logs", async () => {
    const failure = Object.assign(new Error(`Invalid invocation: { text: "${message.text}" }`), { name: "PrismaClientValidationError" });

    const error = await recorder(async () => { throw failure; }).record(webhook, [message]).then(() => undefined, (caught: Error) => caught);

    expect(error?.message).toContain("PrismaClientValidationError");
    expect([error?.message, error?.stack, String(error?.cause)].join()).not.toContain("rahasia");
  });
});
