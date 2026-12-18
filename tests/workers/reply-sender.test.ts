import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MetaCloudApi, MetaCloudApiError } from "../../src/adapters/whatsapp/meta-cloud-api.js";
import type { ReplyPermit } from "../../src/modules/conversations/application/reply-policy.js";
import { MAX_REPLY_AGE_MS, type ReplyDeliveryStore, type ReplyStatus, type ReplyTarget } from "../../src/modules/conversations/domain/reply.js";
import { TemplateCatalogError } from "../../src/modules/templates/application/template-catalog.js";
import type { ProviderOutboundMessage } from "../../src/modules/whatsapp/domain/provider.js";
import { ReplyRateLimitedError, ReplySender, recoverReplies } from "../../src/workers/reply-sender.js";

const now = new Date("2026-12-17T03:00:00.000Z");
const target: ReplyTarget = {
  organizationId: "org-1", senderId: "sender-1", providerPhoneNumberId: "phone-1", isSenderActive: true, contact: { id: "contact-1", phoneE164: "+6281200000001" }, lastInboundAt: now,
};
const permit: ReplyPermit = { allowed: true, recipient: { phoneE164: "+6281200000001" } };

function harness(options: { send?: () => Promise<{ providerMessageId: string }>; check?: () => Promise<ReplyPermit>; createdAt?: Date } = {}) {
  const state: { status: ReplyStatus; failureCode?: string; providerMessageId?: string } = { status: "QUEUED" };
  const store = {
    load: async () => ({ message: { kind: "text" as const, body: "rahasia" }, target, createdAt: options.createdAt ?? now }),
    claim: async () => { if (state.status !== "QUEUED") return false; state.status = "SENDING"; return true; },
    release: async () => { state.status = "QUEUED"; },
    markSent: async (_id: string, providerMessageId: string) => { Object.assign(state, { status: "SENT", providerMessageId }); },
    markUnknown: async () => { state.status = "UNKNOWN"; },
    markFailed: async (_id: string, failureCode: string) => { Object.assign(state, { status: "FAILED", failureCode }); },
    listWaiting: vi.fn(async () => ["reply-1", "reply-2"]),
    markInterrupted: vi.fn(async () => 1),
  } satisfies ReplyDeliveryStore;
  const send = vi.fn(async (_message: ProviderOutboundMessage) => options.send ? options.send() : { providerMessageId: "wamid.1" });
  const check = vi.fn(options.check ?? (async () => permit));
  return { state, store, send, check, sender: new ReplySender({ store, policy: { check }, provider: { send }, now: () => now }) };
}

describe("ReplySender", () => {
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/rahasia|62812/);
    vi.restoreAllMocks();
  });

  it("sends a reply once, marked so that its delivery status finds it again", async () => {
    const { sender, send, state } = harness();
    await Promise.all([sender.send("reply-1", false), sender.send("reply-1", false)]);
    await sender.send("reply-1", true);
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith({ senderPhoneId: "phone-1", recipientPhoneE164: "+6281200000001", message: { kind: "text", body: "rahasia" }, callbackData: "reply:reply-1" });
    expect(state).toEqual({ status: "SENT", providerMessageId: "wamid.1" });
  });

  it("checks the rules again just before sending", async () => {
    const closed = harness({ check: async () => ({ allowed: false, reason: "WINDOW_CLOSED" }) });
    await closed.sender.send("reply-1", false);
    expect(closed.state).toEqual({ status: "FAILED", failureCode: "WINDOW_CLOSED" });
    const paused = harness({ check: async () => { throw new TemplateCatalogError("TEMPLATE_NOT_APPROVED", "paused"); } });
    await paused.sender.send("reply-1", false);
    expect(paused.state).toEqual({ status: "FAILED", failureCode: "TEMPLATE_UNAVAILABLE" });
    const old = harness({ createdAt: new Date(now.getTime() - MAX_REPLY_AGE_MS - 1) });
    await old.sender.send("reply-1", false);
    expect(old.state).toEqual({ status: "FAILED", failureCode: "EXPIRED" });
    for (const { send } of [closed, paused, old]) expect(send).not.toHaveBeenCalled();
  });

  it("stores Meta's code when it refuses the message", async () => {
    const refused = harness({ send: async () => { throw new MetaCloudApiError(400, "refused", undefined, 131047); } });
    await refused.sender.send("reply-1", false);
    expect(refused.state).toEqual({ status: "FAILED", failureCode: "131047" });
    const unexplained = harness({ send: async () => { throw new MetaCloudApiError(403, "refused"); } });
    await unexplained.sender.send("reply-1", false);
    expect(unexplained.state).toEqual({ status: "FAILED", failureCode: "REJECTED" });
  });

  it("tries again after a rate limit and gives up with a clear reason", async () => {
    const { sender, state } = harness({ send: async () => { throw new MetaCloudApiError(400, "slow down", undefined, 131056); } });
    await expect(sender.send("reply-1", false)).rejects.toBeInstanceOf(ReplyRateLimitedError);
    expect(state.status).toBe("QUEUED");
    await sender.send("reply-1", true);
    expect(state).toEqual({ status: "FAILED", failureCode: "RATE_LIMITED" });
  });

  it("never repeats a message that Meta may have accepted", async () => {
    for (const failure of [new TypeError("fetch failed"), new MetaCloudApiError(503, "down"), new MetaCloudApiError(200, "no message ID")]) {
      const { sender, send, state } = harness({ send: async () => { throw failure; } });
      await sender.send("reply-1", false);
      await sender.send("reply-1", true);
      expect(state.status).toBe("UNKNOWN");
      expect(send).toHaveBeenCalledOnce();
    }
  });

  it("starts over when preparing fails, without quoting the database", async () => {
    const { sender, state } = harness({ check: async () => { throw Object.assign(new Error("invalid: rahasia"), { name: "PrismaClientUnknownRequestError" }); } });
    await expect(sender.send("reply-1", false)).rejects.toThrow("Preparing a reply failed (PrismaClientUnknownRequestError).");
    expect(state.status).toBe("QUEUED");
  });

  it("queues lost replies again and settles interrupted ones", async () => {
    const { store } = harness();
    const enqueue = vi.fn(async () => undefined);
    await recoverReplies({ store, queue: { enqueue }, now });
    expect(enqueue.mock.calls).toEqual([["reply-1"], ["reply-2"]]);
    expect(store.listWaiting).toHaveBeenCalledWith(new Date(now.getTime() - 60_000), 100);
    expect(store.markInterrupted).toHaveBeenCalledWith(new Date(now.getTime() - 300_000));
  });
});

describe("Meta error codes", () => {
  const sendWith = async (body: string, status: number) => new MetaCloudApi({ accessToken: "t", apiVersion: "v23.0", transport: async () => new Response(body, { status }) })
    .send({ senderPhoneId: "phone-1", recipientPhoneE164: "+6281200000001", message: { kind: "text", body: "rahasia" } }).then(() => undefined, (caught: MetaCloudApiError) => caught);

  it("are read from a refused send, without Meta's text", async () => {
    const error = await sendWith(JSON.stringify({ error: { code: 131047, message: "rahasia", error_data: { details: "rahasia" } } }), 400);
    expect(error).toMatchObject({ status: 400, providerCode: 131047, failureClass: "PERMANENT", message: "Meta send failed with status 400 (code 131047)." });
    expect(await sendWith(JSON.stringify({ error: { code: 130429 } }), 400)).toMatchObject({ failureClass: "PROVIDER_LIMIT" });
    expect(await sendWith("<html>", 502)).toMatchObject({ failureClass: "TRANSIENT", message: "Meta send failed with status 502." });
  });

  it("are read from a failed status", () => {
    const api = new MetaCloudApi({ accessToken: "t", apiVersion: "v23.0" });
    const statuses = [{ id: "wamid.1", status: "failed", timestamp: "1765600000", errors: [{ code: 131026, message: "Undeliverable" }] }];
    expect(api.normalizeStatus({ entry: [{ changes: [{ value: { statuses } }] }] })).toMatchObject([{ status: "FAILED", errorCode: 131026 }]);
  });
});
