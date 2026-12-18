import { afterEach, describe, expect, it, vi } from "vitest";
import { ReplyPolicy } from "../../src/modules/conversations/application/reply-policy.js";
import { ReplyService } from "../../src/modules/conversations/application/reply-service.js";
import { REPLY_WINDOW_MS, type ConversationReply, type NewReply, type ReplyMessage, type ReplyStore, type ReplyTarget } from "../../src/modules/conversations/domain/reply.js";
import type { ConsentDecision } from "../../src/modules/contacts/domain/types.js";
import { TemplateCatalogError } from "../../src/modules/templates/application/template-catalog.js";
import type { ApprovedTemplate, CatalogTemplate } from "../../src/modules/templates/domain/types.js";
import type { AuthorizationContext, PlatformRole } from "../../src/platform/auth/rbac.js";

const now = new Date("2026-12-17T03:00:00.000Z");
const conversationId = "00000000-0000-4000-8000-0000000000aa";
const key = "00000000-0000-4000-8000-0000000000bb";
const context = (role: PlatformRole = "AGENT"): AuthorizationContext => ({ userId: "agent-1", organizationId: "org-1", roles: [role] });
const text: ReplyMessage = { kind: "text", body: "Baik, kami bantu." };
const template: ReplyMessage = { kind: "template", templateId: "undangan", language: "id", variables: { "1": "Budi" } };
const writtenAgo = (ms: number) => new Date(now.getTime() - ms);
const catalog = (overrides: Partial<CatalogTemplate> = {}): CatalogTemplate => ({
  id: "t-1", organizationId: "org-1", providerTemplateId: "undangan", name: "undangan", language: "id", category: "UTILITY", status: "APPROVED", variables: ["1"], body: "Halo {{1}}", parameterFormat: "POSITIONAL", ...overrides,
});

function harness(options: { target?: Partial<ReplyTarget>; consent?: ConsentDecision; template?: ApprovedTemplate | Error; enqueue?: () => Promise<void> } = {}) {
  const target: ReplyTarget = {
    organizationId: "org-1", senderId: "sender-1", providerPhoneNumberId: "phone-1", isSenderActive: true,
    contact: { id: "contact-1", phoneE164: "+6281200000001" }, lastInboundAt: writtenAgo(1_000), ...options.target,
  };
  const created: NewReply[] = [];
  const reply = (input: Pick<NewReply, "message">): ConversationReply =>
    ({ id: "reply-1", kind: "TEXT", text: null, templateName: null, status: "QUEUED", failureCode: null, author: { id: "agent-1", name: "Ani" }, occurredAt: now, ...(input ? {} : {}) });
  const store: ReplyStore = {
    findTarget: vi.fn(async (organizationId, id) => organizationId === "org-1" && id === conversationId ? target : null),
    findRepeated: async (input) => {
      const earlier = created.find((item) => item.key === input.key);
      if (!earlier) return null;
      return JSON.stringify(earlier.message) === JSON.stringify(input.message) ? { kind: "existing", reply: reply(earlier) } : { kind: "conflict" };
    },
    create: async (input) => { created.push(input); return { kind: "created", reply: reply(input) }; },
  };
  const consentCheck = vi.fn(async () => options.consent ?? { eligible: true as const });
  const policy = new ReplyPolicy({
    consent: { check: consentCheck },
    templates: { validateForDispatch: async () => { if (options.template instanceof Error) throw options.template; return options.template ?? catalog(); } },
  });
  const enqueue = vi.fn(options.enqueue ?? (async () => undefined));
  const list = vi.fn(async () => [catalog(), catalog({ providerTemplateId: "otp", category: "AUTHENTICATION" }), catalog({ providerTemplateId: "jeda", status: "PAUSED" })]);
  return { service: new ReplyService({ store, queue: { enqueue }, policy, templates: { list }, now: () => now }), store, created, enqueue, consentCheck };
}

describe("ReplyService", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("needs conversation:write", async () => {
    const { service, store } = harness();
    for (const role of ["CAMPAIGN_MANAGER", "ANALYST", "API_USER"] as const) {
      await expect(service.send(context(role), conversationId, { key, message: text })).rejects.toThrow("Permission denied: conversation:write");
      await expect(service.listTemplates(context(role))).rejects.toThrow("Permission denied: conversation:write");
    }
    expect(store.findTarget).not.toHaveBeenCalled();
  });

  it("stores the reply with its author and queues only its ID", async () => {
    const { service, created, enqueue } = harness();
    await service.send(context(), conversationId, { key: key.toUpperCase(), message: { kind: "text", body: "  Baik, kami bantu.\n" } });
    expect(created).toEqual([{ conversationId, organizationId: "org-1", key, authorId: "agent-1", message: text, text: "Baik, kami bantu." }]);
    expect(enqueue).toHaveBeenCalledWith("reply-1");
  });

  it("accepts free text until exactly 24 hours after the customer's last message", async () => {
    const send = (lastInboundAt: Date | null) => harness({ target: { lastInboundAt } }).service.send(context(), conversationId, { key, message: text });
    await expect(send(writtenAgo(REPLY_WINDOW_MS - 1))).resolves.toBeDefined();
    for (const closed of [writtenAgo(REPLY_WINDOW_MS), writtenAgo(REPLY_WINDOW_MS * 3), null]) {
      await expect(send(closed)).rejects.toMatchObject({ code: "WINDOW_CLOSED" });
    }
  });

  it("does not ask for marketing consent to answer within the window", async () => {
    const { service, consentCheck } = harness({ consent: { eligible: false, reason: "SUPPRESSED" } });
    await expect(service.send(context(), conversationId, { key, message: text })).resolves.toBeDefined();
    expect(consentCheck).not.toHaveBeenCalled();
  });

  it("sends a template after the window, with the text the customer will see", async () => {
    const { service, created } = harness({ target: { lastInboundAt: writtenAgo(REPLY_WINDOW_MS * 2) } });
    await service.send(context(), conversationId, { key, message: template });
    expect(created).toMatchObject([{ message: { ...template, parameterFormat: "POSITIONAL" }, text: "Halo Budi" }]);
  });

  it("respects opt-outs and marketing consent for templates", async () => {
    const send = (options: Parameters<typeof harness>[0]) => harness(options).service.send(context(), conversationId, { key, message: template });
    await expect(send({ consent: { eligible: false, reason: "SUPPRESSED" } })).rejects.toMatchObject({ code: "OPTED_OUT" });
    await expect(send({ consent: { eligible: false, reason: "NO_CONSENT" } })).resolves.toBeDefined();
    await expect(send({ consent: { eligible: false, reason: "NO_CONSENT" }, template: catalog({ category: "MARKETING" }) })).rejects.toMatchObject({ code: "NO_MARKETING_CONSENT" });
    await expect(send({ template: catalog({ category: "AUTHENTICATION" }) })).rejects.toMatchObject({ code: "TEMPLATE_UNAVAILABLE" });
    await expect(send({ template: new TemplateCatalogError("TEMPLATE_NOT_APPROVED", "Template is not approved for sending.") })).rejects.toThrow("not approved");
  });

  it("refuses when the number is unknown or the sender is inactive", async () => {
    await expect(harness({ target: { contact: null } }).service.send(context(), conversationId, { key, message: text })).rejects.toMatchObject({ code: "NO_PHONE_NUMBER" });
    await expect(harness({ target: { isSenderActive: false } }).service.send(context(), conversationId, { key, message: text })).rejects.toMatchObject({ code: "SENDER_UNAVAILABLE" });
  });

  it("creates one reply for a repeated key, also after the window closed, and refuses the key for other text", async () => {
    const target: Partial<ReplyTarget> = { lastInboundAt: writtenAgo(1) };
    const { service, created, store } = harness({ target });
    await service.send(context(), conversationId, { key, message: text });
    vi.mocked(store.findTarget).mockResolvedValue({ organizationId: "org-1", senderId: "s", providerPhoneNumberId: "p", isSenderActive: true, contact: null, lastInboundAt: null });
    await expect(service.send(context(), conversationId, { key, message: text })).resolves.toMatchObject({ id: "reply-1" });
    await expect(service.send(context(), conversationId, { key, message: { kind: "text", body: "lain" } })).rejects.toThrow("Invalid key");
    expect(created).toHaveLength(1);
  });

  it("keeps an accepted reply when the queue is down; the worker finds it later", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { service, created } = harness({ enqueue: async () => { throw new Error("redis down"); } });
    await expect(service.send(context(), conversationId, { key, message: text })).resolves.toMatchObject({ status: "QUEUED" });
    expect(created).toHaveLength(1);
    expect(JSON.stringify(error.mock.calls)).not.toContain("kami bantu");
  });

  it("refuses blank or overlong text, malformed keys and unknown conversations", async () => {
    const { service } = harness();
    for (const body of ["", " \n ", "a".repeat(4_097)]) await expect(service.send(context(), conversationId, { key, message: { kind: "text", body } })).rejects.toThrow("Invalid message");
    await expect(service.send(context(), conversationId, { key: "1", message: text })).rejects.toThrow("Invalid key");
    for (const id of ["nope", key]) await expect(service.send(context(), id, { key, message: text })).rejects.toThrow("not found");
    await expect(service.send({ ...context(), organizationId: "org-2" }, conversationId, { key, message: text })).rejects.toThrow("not found");
  });

  it("offers agents only approved templates that suit a conversation", async () => {
    await expect(harness().service.listTemplates(context())).resolves.toEqual([
      { providerTemplateId: "undangan", name: "undangan", language: "id", category: "UTILITY", variables: ["1"], body: "Halo {{1}}" },
    ]);
  });
});
