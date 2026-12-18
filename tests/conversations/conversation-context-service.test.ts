import { describe, expect, it, vi } from "vitest";
import { ConversationContextService } from "../../src/modules/conversations/application/conversation-context-service.js";
import type { ConversationContextStore } from "../../src/modules/conversations/domain/context.js";
import { can, type AuthorizationContext, type PlatformRole } from "../../src/platform/auth/rbac.js";

const conversationId = "00000000-0000-4000-8000-0000000000aa";
const tagId = "00000000-0000-4000-8000-0000000000bb";
const ani = "00000000-0000-4000-8000-000000000001";
const context = (role: PlatformRole = "AGENT"): AuthorizationContext => ({ userId: ani, organizationId: "org-1", roles: [role] });
const at = new Date("2026-12-19T03:00:00Z");

function harness(overrides: Partial<ConversationContextStore> = {}) {
  const store = {
    panel: vi.fn(async () => ({ conversationId, contact: { id: "c1", name: "Ani", phoneE164: "+628111" }, profileName: null, labels: [], consent: null, campaigns: [] })),
    addLabel: vi.fn(async () => ({ kind: "changed" as const, labels: [{ id: tagId, name: "VIP" }] })),
    removeLabel: vi.fn(async () => ({ kind: "changed" as const, labels: [] })),
    addNote: vi.fn(async (input: { text: string }) => ({ id: "n1", text: input.text, author: { id: ani, name: "Ani" }, occurredAt: at })),
    listLabels: vi.fn(async () => [{ id: tagId, name: "VIP" }]),
    ...overrides,
  } satisfies ConversationContextStore;
  return { store, service: new ConversationContextService(store) };
}

describe("conversation context service", () => {
  it("shows the contact panel to anyone who reads conversations, with a bounded campaign history", async () => {
    const { store, service } = harness();
    await expect(service.panel(context(), conversationId)).resolves.toMatchObject({ contact: { name: "Ani" } });
    expect(store.panel).toHaveBeenCalledWith("org-1", conversationId, 10);
    await expect(service.panel(context("CAMPAIGN_MANAGER"), conversationId)).rejects.toThrow("Permission denied: conversation:read");
  });

  it("refuses an unknown conversation", async () => {
    const { service } = harness({ panel: vi.fn(async () => null), addNote: vi.fn(async () => null), addLabel: vi.fn(async () => ({ kind: "not_found" as const })) });
    await expect(service.panel(context(), conversationId)).rejects.toThrow("Conversation was not found.");
    await expect(service.panel(context(), "x")).rejects.toThrow("Conversation was not found.");
    await expect(service.addNote(context(), conversationId, "Catatan")).rejects.toThrow("Conversation was not found.");
    await expect(service.addLabel(context(), conversationId, "VIP")).rejects.toThrow("Conversation was not found.");
  });

  it("adds a label by its normalized name, like a contact tag", async () => {
    const { store, service } = harness();
    await expect(service.addLabel(context(), conversationId, "  Pelanggan   Baru ")).resolves.toEqual({ labels: [{ id: tagId, name: "VIP" }] });
    expect(store.addLabel).toHaveBeenCalledWith({ organizationId: "org-1", conversationId, actorId: ani, name: "Pelanggan Baru", key: "pelanggan baru" });
  });

  it("rejects empty or long labels and labels for a conversation without a contact", async () => {
    const { store, service } = harness({ addLabel: vi.fn(async () => ({ kind: "no_contact" as const })) });
    await expect(service.addLabel(context(), conversationId, "  ")).rejects.toThrow(/^Invalid label/);
    await expect(service.addLabel(context(), conversationId, "x".repeat(61))).rejects.toThrow(/^Invalid label/);
    expect(store.addLabel).not.toHaveBeenCalled();
    await expect(service.addLabel(context(), conversationId, "VIP")).rejects.toThrow(/no phone number/);
  });

  it("removes a label by tag ID", async () => {
    const { store, service } = harness();
    await expect(service.removeLabel(context(), conversationId, tagId)).resolves.toEqual({ labels: [] });
    expect(store.removeLabel).toHaveBeenCalledWith({ organizationId: "org-1", conversationId, actorId: ani, tagId });
    await expect(service.removeLabel(context(), conversationId, "x")).rejects.toThrow(/^Invalid label/);
  });

  it("adds a trimmed note and names its author", async () => {
    const { store, service } = harness();
    await expect(service.addNote(context(), conversationId, "  Sudah ditelepon.\n")).resolves.toMatchObject({ text: "Sudah ditelepon.", author: { id: ani } });
    expect(store.addNote).toHaveBeenCalledWith({ organizationId: "org-1", conversationId, authorId: ani, text: "Sudah ditelepon." });
    await expect(service.addNote(context(), conversationId, " ")).rejects.toThrow(/^Invalid note/);
    await expect(service.addNote(context(), conversationId, "x".repeat(2001))).rejects.toThrow(/^Invalid note/);
  });

  it("needs the write permission to change labels and notes", async () => {
    const { store, service } = harness();
    await expect(service.addLabel(context("ANALYST"), conversationId, "VIP")).rejects.toThrow("Permission denied: conversation:write");
    await expect(service.removeLabel(context("ANALYST"), conversationId, tagId)).rejects.toThrow("Permission denied: conversation:write");
    await expect(service.addNote(context("ANALYST"), conversationId, "x")).rejects.toThrow("Permission denied: conversation:write");
    expect(store.addLabel).not.toHaveBeenCalled();
    expect(store.addNote).not.toHaveBeenCalled();
  });

  it("lists labels for the inbox filter", async () => {
    const { service } = harness();
    await expect(service.listLabels(context())).resolves.toEqual([{ id: tagId, name: "VIP" }]);
  });

  it("offers no way to change consent, and agents have no permission that would", () => {
    const service = harness().service as unknown as Record<string, unknown>;
    const methods = Object.getOwnPropertyNames(ConversationContextService.prototype).filter((name) => name !== "constructor");
    expect(methods.filter((name) => /consent|opt/i.test(name))).toEqual([]);
    expect(typeof service.panel).toBe("function");
    expect(can(context(), "contact:write")).toBe(false);
  });
});
