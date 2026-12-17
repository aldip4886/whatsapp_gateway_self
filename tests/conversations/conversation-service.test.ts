import { describe, expect, it, vi } from "vitest";
import { ConversationService } from "../../src/modules/conversations/application/conversation-service.js";
import type { CampaignThreadMessage, ConversationRepository, ConversationSummary, StoredInboundMessage } from "../../src/modules/conversations/domain/conversation.js";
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
  lastMessage: null,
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

/** Applies the cursor and limit like the database does. */
function repository(inboundRows: StoredInboundMessage[] = [], campaignRows: CampaignThreadMessage[] = []) {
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
    listCampaignMessages: vi.fn(page(campaignRows)),
  } satisfies ConversationRepository;
}

describe("ConversationService", () => {
  it("needs conversation:read, which only administrators have so far", async () => {
    const service = new ConversationService(repository());
    for (const role of ["CAMPAIGN_MANAGER", "ANALYST", "API_USER"] as const) {
      await expect(service.list(context(role), {})).rejects.toThrow("Permission denied: conversation:read");
      await expect(service.get(context(role), conversationId, {})).rejects.toThrow("Permission denied: conversation:read");
    }
    for (const role of ["ADMIN", "SUPER_ADMIN"] as const) {
      await expect(service.list(context(role), {})).resolves.toMatchObject({ total: 1 });
    }
  });

  it("lists a page of the caller's organization", async () => {
    const store = repository();

    await expect(new ConversationService(store).list(context("ADMIN"), { page: 2, limit: 10 })).resolves.toEqual({ conversations: [summary], total: 1, page: 2, limit: 10 });
    expect(store.list).toHaveBeenCalledWith("org-1", { page: 2, limit: 10 });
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

  it("walks through every message once, also when times are equal", async () => {
    const service = new ConversationService(repository([inbound(1, 1), inbound(2, 1), inbound(5, 2)], [campaign(3, 1), campaign(4, 1), campaign(6, 0)]));
    const seen: string[] = [];
    let before: string | undefined;
    do {
      const page = await service.get(context("ADMIN"), conversationId, { limit: 2, ...(before ? { before } : {}) });
      seen.push(...page.messages.map((message) => message.id));
      before = page.nextCursor ?? undefined;
    } while (before);

    expect(seen).toEqual([5, 4, 3, 2, 1, 6].map(id));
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
