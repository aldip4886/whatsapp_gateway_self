import { describe, expect, it, vi } from "vitest";
import { ConversationService } from "../../src/modules/conversations/application/conversation-service.js";
import type { CampaignThreadMessage, ConversationRepository, ConversationSummary, StoredInboundMessage } from "../../src/modules/conversations/domain/conversation.js";
import type { ConversationNote } from "../../src/modules/conversations/domain/context.js";
import type { ConversationReply } from "../../src/modules/conversations/domain/reply.js";
import type { AuthorizationContext, PlatformRole } from "../../src/platform/auth/rbac.js";

const conversationId = "00000000-0000-4000-8000-0000000000aa";
const id = (suffix: number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
const at = (second: number) => new Date(Date.UTC(2026, 11, 17, 3, 0, second));
const context = (...roles: PlatformRole[]): AuthorizationContext => ({ userId: "user-1", organizationId: "org-1", roles });
const summary: ConversationSummary = {
  id: conversationId,
  senderId: "sender-1",
  contact: { id: "contact-1", phoneE164: "+6281200000001", name: null },
  profileName: "Budi",
  lastMessageAt: at(9),
  lastInboundAt: at(9),
  inboundCount: 3,
  unreadCount: 1,
  lastMessage: null,
  status: "OPEN",
  assignee: null,
  waitingSince: null,
  labels: [],
};
const inbound = (suffix: number, second: number): StoredInboundMessage =>
  ({ id: id(suffix), kind: "TEXT", providerType: "text", text: `in-${suffix}`, media: null, occurredAt: at(second) });
const campaign = (suffix: number, second: number, overrides: Partial<CampaignThreadMessage> = {}): CampaignThreadMessage => ({
  id: id(suffix),
  status: "DELIVERED",
  failureReason: null,
  occurredAt: at(second),
  campaign: { id: "campaign-1", name: "Undangan" },
  message: { kind: "text", body: "Halo" },
  templateBody: null,
  ...overrides,
});

const reply = (suffix: number, second: number): ConversationReply =>
  ({ id: id(suffix), kind: "TEXT", text: "Baik", templateName: null, status: "SENT", failureCode: null, author: { id: "agent-1", name: "Ani" }, occurredAt: at(second) });

/** Applies the cursor and limit like the database does. */
const note = (suffix: number, second: number): ConversationNote =>
  ({ id: id(suffix), text: "Sudah ditelepon", author: { id: "agent-1", name: "Ani" }, occurredAt: at(second) });

function repository(inboundRows: StoredInboundMessage[] = [], campaignRows: CampaignThreadMessage[] = [], replyRows: ConversationReply[] = [], noteRows: ConversationNote[] = []) {
  type Query = { before?: { occurredAt: Date; id: string }; limit: number };
  const page = <Row extends { id: string; occurredAt: Date }>(rows: Row[]) => async (_conversation: unknown, { before, limit }: Query) =>
    rows
      .filter((row) => !before || row.occurredAt < before.occurredAt || (+row.occurredAt === +before.occurredAt && row.id < before.id))
      .sort((left, right) => +right.occurredAt - +left.occurredAt || (left.id < right.id ? 1 : -1))
      .slice(0, limit);
  return {
    list: vi.fn(async () => ({ conversations: [summary], total: 1 })),
    find: vi.fn(async (organizationId: string, wanted: string) => organizationId === "org-1" && wanted === conversationId ? summary : null),
    listInbound: vi.fn(page(inboundRows)),
    listReplies: vi.fn(page(replyRows)),
    listNotes: vi.fn(page(noteRows)),
    markRead: vi.fn(async () => undefined),
    listCampaignMessages: vi.fn(page(campaignRows)),
  } satisfies ConversationRepository;
}

describe("ConversationService", () => {
  it("needs conversation:read, which administrators and agents have", async () => {
    const service = new ConversationService(repository());
    for (const role of ["CAMPAIGN_MANAGER", "ANALYST", "API_USER"] as const) {
      await expect(service.list(context(role), {})).rejects.toThrow("Permission denied: conversation:read");
      await expect(service.get(context(role), conversationId, {})).rejects.toThrow("Permission denied: conversation:read");
    }
    for (const role of ["ADMIN", "SUPER_ADMIN", "AGENT"] as const) {
      await expect(service.list(context(role), {})).resolves.toMatchObject({ total: 1 });
    }
  });

  it("lists a page of the caller's organization", async () => {
    const store = repository();

    await expect(new ConversationService(store).list(context("ADMIN"), { page: 2, limit: 10 })).resolves.toEqual({ conversations: [summary], total: 1, page: 2, limit: 10 });
    expect(store.list).toHaveBeenCalledWith("org-1", { page: 2, limit: 10, view: "all" });
  });

  it("refuses pages, limits and cursors that are not valid", async () => {
    const service = new ConversationService(repository());
    await expect(service.list(context("ADMIN"), { page: 0 })).rejects.toThrow("Invalid page");
    await expect(service.list(context("ADMIN"), { page: Number.MAX_SAFE_INTEGER })).rejects.toThrow("Invalid page");
    await expect(service.list(context("ADMIN"), { limit: 101 })).rejects.toThrow("Invalid limit");
    await expect(service.get(context("ADMIN"), conversationId, { limit: 0 })).rejects.toThrow("Invalid limit");
    await expect(service.get(context("ADMIN"), conversationId, { before: "x" })).rejects.toThrow("Invalid before");
  });

  it("does not reveal a conversation of another organization or a malformed ID", async () => {
    const store = repository();
    const service = new ConversationService(store);
    await expect(service.get({ ...context("ADMIN"), organizationId: "org-2" }, conversationId, {})).rejects.toThrow("not found");
    await expect(service.get(context("ADMIN"), "not-a-uuid", {})).rejects.toThrow("not found");
    expect(store.listInbound).not.toHaveBeenCalled();
  });

  it("mixes customer and campaign messages by time, newest first", async () => {
    const service = new ConversationService(repository([inbound(1, 5), inbound(2, 1)], [campaign(3, 3)]));

    const { conversation, messages, nextCursor } = await service.get(context("ADMIN"), conversationId, {});

    expect(conversation).toEqual(summary);
    expect(messages.map(({ direction, text }) => [direction, text])).toEqual([["INBOUND", "in-1"], ["OUTBOUND", "Halo"], ["INBOUND", "in-2"]]);
    expect(messages[1]).toMatchObject({ status: "DELIVERED", campaign: { id: "campaign-1", name: "Undangan" } });
    expect(nextCursor).toBeNull();
  });

  it("shows internal notes in the history with their author, apart from messages", async () => {
    const service = new ConversationService(repository([inbound(1, 1)], [], [reply(2, 3)], [note(3, 2)]));

    const { messages } = await service.get(context("AGENT"), conversationId, {});

    expect(messages.map(({ direction }) => direction)).toEqual(["OUTBOUND", "NOTE", "INBOUND"]);
    expect(messages[1]).toEqual({ id: id(3), direction: "NOTE", text: "Sudah ditelepon", author: { id: "agent-1", name: "Ani" }, occurredAt: at(2) });
  });

  it("walks through every message once, also when times are equal", async () => {
    const service = new ConversationService(repository([inbound(1, 1), inbound(2, 1), inbound(5, 2)], [campaign(3, 1), campaign(4, 1), campaign(6, 0)], [reply(7, 1)], [note(8, 0)]));
    const seen: string[] = [];
    let before: string | undefined;
    do {
      const page = await service.get(context("ADMIN"), conversationId, { limit: 2, ...(before ? { before } : {}) });
      seen.push(...page.messages.map((message) => message.id));
      before = page.nextCursor ?? undefined;
    } while (before);

    expect(seen).toEqual([5, 7, 4, 3, 2, 1, 8, 6].map(id));
  });

  it("says how long free text can still be sent", async () => {
    const remaining = async (now: Date) => (await new ConversationService(repository(), () => now).get(context("AGENT"), conversationId, {})).replyWindow;
    const closesAt = new Date(at(9).getTime() + 24 * 3_600_000);
    await expect(remaining(at(9))).resolves.toEqual({ closesAt, remainingMs: 24 * 3_600_000 });
    await expect(remaining(new Date(closesAt.getTime() + 5))).resolves.toEqual({ closesAt, remainingMs: 0 });
  });

  it("marks messages as read and searches within the organization", async () => {
    const store = repository();
    const service = new ConversationService(store);
    await service.markRead(context("AGENT"), conversationId, 3);
    expect(store.markRead).toHaveBeenCalledWith("org-1", conversationId, 3);
    for (const count of [-1, 1.5, Number.NaN, 2 ** 31]) await expect(service.markRead(context("AGENT"), conversationId, count)).rejects.toThrow("Invalid count");
    await expect(service.markRead(context("ANALYST"), conversationId, 3)).rejects.toThrow("Permission denied");
    await service.list(context("AGENT"), { search: "  budi " });
    expect(store.list).toHaveBeenLastCalledWith("org-1", { page: 1, limit: 25, view: "all", search: "budi" });
  });

  it("filters by view, and shows nobody's own conversations to callers who are not members", async () => {
    const store = repository();
    const service = new ConversationService(store);
    const member = { userId: "00000000-0000-4000-8000-000000000001", organizationId: "org-1", roles: ["AGENT"] } satisfies AuthorizationContext;
    await service.list(member, { view: "mine" });
    expect(store.list).toHaveBeenLastCalledWith("org-1", { page: 1, limit: 25, view: "mine", memberId: member.userId });
    await service.list(member, { view: "waiting" });
    expect(store.list).toHaveBeenLastCalledWith("org-1", { page: 1, limit: 25, view: "waiting" });
    await expect(service.list(context("ADMIN"), { view: "mine" })).resolves.toEqual({ conversations: [], total: 0, page: 1, limit: 25 });
    expect(store.list).toHaveBeenCalledTimes(2);
    await expect(service.list(member, { view: "closed" })).rejects.toThrow("Invalid view");
  });

  it("filters by label, and refuses a label that is not an ID", async () => {
    const store = repository();
    const service = new ConversationService(store);
    const label = "00000000-0000-4000-8000-0000000000BB";
    await service.list(context("AGENT"), { view: "waiting", label });
    expect(store.list).toHaveBeenLastCalledWith("org-1", { page: 1, limit: 25, view: "waiting", labelId: label.toLowerCase() });
    await expect(service.list(context("AGENT"), { label: "vip" })).rejects.toThrow("Invalid label");
  });

  it("shows templates with the recipient's values, media, and failures", async () => {
    const template = { kind: "template" as const, templateId: "undangan", language: "id", variables: { "1": "Budi", "2": "Senin" } };
    const service = new ConversationService(repository([], [
      campaign(1, 4, { message: template, templateBody: "Halo {{1}}, hadir {{2}}." }),
      campaign(2, 3, { message: template }),
      campaign(3, 2, { message: { kind: "media", mediaType: "document", url: "https://example.com/a.pdf", caption: "Jadwal", fileName: "a.pdf" } }),
      campaign(4, 1, { status: "FAILED", failureReason: "Business Account locked" }),
    ]));

    const { messages } = await service.get(context("ADMIN"), conversationId, {});

    expect(messages).toMatchObject([
      { kind: "TEMPLATE", text: "Halo Budi, hadir Senin.", templateName: "undangan" },
      { kind: "TEMPLATE", text: null, templateName: "undangan" },
      { kind: "DOCUMENT", text: "Jadwal", media: { url: "https://example.com/a.pdf", fileName: "a.pdf" } },
      { status: "FAILED", failureReason: "Business Account locked" },
    ]);
  });
});
