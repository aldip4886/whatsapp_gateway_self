import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseClient } from "../../src/adapters/database/prisma-client.js";
import type { NormalizedInboundMessage, NormalizedMarketingPreference } from "../../src/modules/whatsapp/domain/provider.js";
import { recordOptOuts } from "../../src/workers/opt-out-recorder.js";

const webhook = { id: "webhook-1", provider: "whatsapp", payload: {}, processedAt: null };
const occurredAt = new Date("2026-12-17T03:00:00.000Z");
const message = (text: string, overrides: Partial<NormalizedInboundMessage> = {}): NormalizedInboundMessage =>
  ({ providerPhoneNumberId: "phone-1", providerMessageId: "wamid.1", phoneE164: "+6281200000001", text, content: { kind: "TEXT", providerType: "text" }, occurredAt, ...overrides });
const preference = (value: "STOP" | "RESUME", overrides: Partial<NormalizedMarketingPreference> = {}): NormalizedMarketingPreference =>
  ({ providerPhoneNumberId: "phone-1", phoneE164: "+6281200000001", value, occurredAt, ...overrides });

function createHarness(options: { sender?: boolean; duplicate?: boolean; repliedTo?: string | null; knownUser?: string } = {}) {
  const consents: Array<Record<string, unknown>> = [];
  const audits: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const upsert = vi.fn(async () => ({ id: "contact-1" }));
  const tables = {
    sender: { findUnique: vi.fn(async () => options.sender === false ? null : { id: "sender-1", organizationId: "org-1" }) },
    contact: { upsert },
    messageSendOutcome: { findFirst: vi.fn(async () => options.repliedTo ? { recipientId: options.repliedTo } : null) },
    conversation: { findUnique: vi.fn(async () => options.knownUser ? { contactId: options.knownUser } : null) },
    consent: { createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => { if (options.duplicate) return { count: 0 }; consents.push(...data); return { count: data.length }; }) },
    auditLog: { create: vi.fn(async ({ data }: { data: never }) => { audits.push(data); }) },
  };
  const database = { ...tables, $transaction: async (run: (transaction: unknown) => unknown) => run(tables) } as unknown as DatabaseClient;
  return { database, tables, consents, audits, upsert };
}

describe("recordOptOuts", () => {
  let info: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { info = vi.spyOn(console, "info").mockImplementation(() => undefined); });
  afterEach(() => { info.mockRestore(); });

  it("records an opt-out from a keyword with its source and an audit event", async () => {
    const { database, consents, audits, upsert } = createHarness();

    await expect(recordOptOuts(database, webhook, [message(" Berhenti ")], [])).resolves.toBe(1);

    expect(consents).toEqual([{ contactId: "contact-1", organizationId: "org-1", senderId: "sender-1", status: "OPTED_OUT", source: "whatsapp-keyword", scope: "all", providerEventId: "message:wamid.1" }]);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { organizationId_phoneE164: { organizationId: "org-1", phoneE164: "+6281200000001" } }, update: {} }));
    expect(audits).toEqual([{ organizationId: "org-1", type: "consent.recorded", payload: { contactId: "contact-1", senderId: "sender-1", status: "OPTED_OUT", source: "whatsapp-keyword", webhookEventId: "webhook-1" } }]);
  });

  it("ignores ordinary messages without touching the database", async () => {
    const { database, tables } = createHarness();

    await expect(recordOptOuts(database, webhook, [message("Tolong jangan stop pelatihannya"), message("Terima kasih")], [])).resolves.toBe(0);

    expect(tables.sender.findUnique).not.toHaveBeenCalled();
  });

  it("records a stop from WhatsApp's own marketing setting", async () => {
    const { database, consents } = createHarness();

    await recordOptOuts(database, webhook, [], [preference("STOP")]);

    expect(consents).toEqual([expect.objectContaining({ status: "OPTED_OUT", source: "whatsapp-marketing-preference", providerEventId: "preference:phone-1:+6281200000001:STOP:1797476400000" })]);
  });

  it("only audits a resume and never restores consent", async () => {
    const { database, consents, audits } = createHarness();

    await recordOptOuts(database, webhook, [], [preference("RESUME")]);

    expect(consents).toEqual([]);
    expect(audits).toEqual([expect.objectContaining({ type: "consent.resume-requested", payload: expect.objectContaining({ contactId: "contact-1" }) })]);
  });

  it("does not audit a duplicate again", async () => {
    const { database, audits } = createHarness({ duplicate: true });

    await recordOptOuts(database, webhook, [message("STOP")], []);

    expect(audits).toEqual([]);
  });

  it("identifies a sender without a phone number through the message they replied to", async () => {
    const { database, consents } = createHarness({ repliedTo: "contact-9" });
    const { phoneE164: _hidden, ...withoutPhone } = message("STOP", { repliedToProviderMessageId: "wamid.outbound" });

    await recordOptOuts(database, webhook, [withoutPhone], []);

    expect(consents).toEqual([expect.objectContaining({ contactId: "contact-9" })]);
  });

  it("identifies a sender without a phone number through their earlier conversation", async () => {
    const { database, tables, consents } = createHarness({ knownUser: "contact-7" });
    const { phoneE164: _hidden, ...withoutPhone } = preference("STOP", { providerUserId: "ID.123" });

    await recordOptOuts(database, webhook, [], [withoutPhone]);

    expect(tables.conversation.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { senderId_providerUserId: { senderId: "sender-1", providerUserId: "ID.123" } } }));
    expect(consents).toEqual([expect.objectContaining({ contactId: "contact-7", status: "OPTED_OUT" })]);
  });

  it("logs requests that cannot be matched, without personal data", async () => {
    const { phoneE164: _hidden, ...withoutPhone } = preference("STOP");
    const unknownContact = createHarness();
    await recordOptOuts(unknownContact.database, webhook, [], [withoutPhone]);
    const unknownSender = createHarness({ sender: false });
    await recordOptOuts(unknownSender.database, webhook, [message("STOP")], []);

    expect(unknownContact.consents.concat(unknownSender.consents)).toEqual([]);
    const logs = info.mock.calls.map(([line]: unknown[]) => JSON.parse(String(line)));
    expect(logs).toEqual([
      expect.objectContaining({ event: "webhook_opt_out_unmatched", reason: "unknown_contact" }),
      expect.objectContaining({ event: "webhook_opt_out_unmatched", reason: "unknown_sender" }),
    ]);
    expect(JSON.stringify(logs)).not.toContain("62812");
  });
});
