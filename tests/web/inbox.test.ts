import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import {
  AssignmentError, ReplyError, assignConversation, getThread, listAssignees, listConversations, markRead, sendReply, setConversationStatus, type ThreadMessage,
} from "../../apps/web/lib/inbox-api.js";
import {
  CONVERSATION_VIEWS, conversationTitle, createReplyKeys, ownerText, failureOf, failureText, kindLabel, mergeMessages, previewText, remainingText, replyFromTemplate, replyFromText, templateText,
} from "../../apps/web/lib/inbox-view.js";

const message = (id: string, second: number, overrides: Partial<ThreadMessage> = {}): ThreadMessage =>
  ({ id, direction: "INBOUND", kind: "TEXT", text: id, occurredAt: new Date(second * 1_000).toISOString(), ...overrides });
const answering = (body: unknown, status = 200) => vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(status === 204 ? null : JSON.stringify(body), { status }));

describe("message bubble", () => {
  it("renders hostile content as text everywhere", async () => {
    const script = "<script>alert(1)</script><img src=x onerror=alert(1)>";
    // The web app's own React, loaded without pulling JSX into the root type check.
    const { createElement } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("react");
    const { renderToStaticMarkup } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("react-dom/server");
    const path = "../../apps/web/app/inbox/message-bubble.tsx";
    const { MessageBubble } = await import(path) as { MessageBubble: unknown };
    const render = (overrides: Partial<ThreadMessage>) => renderToStaticMarkup(createElement(MessageBubble, { message: message("1", 1, overrides) })) as string;

    const html = [
      render({ text: script }),
      render({ kind: "DOCUMENT", media: { fileName: script }, text: script }),
      render({ kind: "UNSUPPORTED", providerType: script, text: null }),
      render({ direction: "OUTBOUND", campaign: { id: "c", name: script }, status: "FAILED", failureReason: script }),
      render({ direction: "OUTBOUND", author: { id: "a", name: script }, status: script, failureCode: script, templateName: script, kind: "TEMPLATE" }),
    ].join("");

    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toMatch(/<script|<img/);
  });
});

describe("inbox API client", () => {
  it("asks for pages, searches and older messages", async () => {
    const fetcher = answering({});
    await listConversations({ search: " budi & co ", page: 2 }, fetcher);
    await listConversations({ search: "", page: 1 }, fetcher);
    await listConversations({ search: "", page: 1, view: "waiting" }, fetcher);
    await getThread("c/1", "12_ab", fetcher);
    await markRead("c1", 4, fetcher).catch(() => undefined);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/conversations?page=2&query=budi+%26+co", "/api/v1/conversations?page=1", "/api/v1/conversations?page=1&view=waiting", "/api/v1/conversations/c%2F1?before=12_ab", "/api/v1/conversations/c1/read",
    ]);
  });

  it("returns an accepted reply as an outbound message and a refusal with its code", async () => {
    const input = { key: "k", message: { kind: "text" as const, body: "Baik" } };
    await expect(sendReply("c1", input, answering({ id: "r1", kind: "TEXT", status: "QUEUED" }, 202))).resolves.toMatchObject({ id: "r1", direction: "OUTBOUND" });
    const refused = await sendReply("c1", input, answering({ error: "closed", code: "WINDOW_CLOSED" }, 409)).catch((cause: unknown) => cause);
    expect(refused).toBeInstanceOf(ReplyError);
    expect(refused).toMatchObject({ code: "WINDOW_CLOSED" });
  });

  it("assigns with the owner that was seen, and reports who took it first", async () => {
    const fetcher = answering({ assignee: { id: "m1", name: "Ani" } });
    await expect(assignConversation("c1", { assigneeId: "m1", expectedAssigneeId: null }, fetcher)).resolves.toEqual({ id: "m1", name: "Ani" });
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/v1/conversations/c1/assignment");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ assigneeId: "m1", expectedAssigneeId: null });
    const taken = await assignConversation("c1", { assigneeId: "m1", expectedAssigneeId: null }, answering({ error: "changed", code: "ASSIGNMENT_CHANGED", assignee: { id: "m2", name: "Budi" } }, 409)).catch((cause: unknown) => cause);
    expect(taken).toBeInstanceOf(AssignmentError);
    expect(taken).toMatchObject({ assignee: { id: "m2", name: "Budi" }, message: "Percakapan ini sudah ditangani Budi." });

    const status = answering(null, 204);
    await setConversationStatus("c1", "RESOLVED", status);
    expect(JSON.parse(String(status.mock.calls[0]?.[1]?.body))).toEqual({ status: "RESOLVED" });
    await expect(listAssignees(answering({ members: [{ id: "m1", name: "Ani" }] }))).resolves.toEqual([{ id: "m1", name: "Ani" }]);
  });
});

describe("inbox view", () => {
  it("names the owner from the reader's point of view, and offers every view", () => {
    expect(ownerText(null, "m1")).toBe("Belum ada yang menangani");
    expect(ownerText({ id: "m1", name: "Ani" }, "m1")).toBe("Ditangani Anda");
    expect(ownerText({ id: "m2", name: "Budi" }, "m1")).toBe("Ditangani Budi");
    expect(ownerText({ id: "m2", name: null }, "m1")).toBe("Ditangani anggota tim");
    expect(CONVERSATION_VIEWS.map(({ value }) => value)).toEqual(["all", "unassigned", "mine", "waiting", "resolved"]);
  });

  it("names a conversation by the contact, then the profile, then the number", () => {
    const contact = { id: "1", phoneE164: "+62812", name: "Ani" };
    expect(conversationTitle({ contact, profileName: "x" })).toBe("Ani");
    expect(conversationTitle({ contact: { ...contact, name: null }, profileName: "Budi" })).toBe("Budi");
    expect(conversationTitle({ contact: { ...contact, name: null }, profileName: null })).toBe("+62812");
    expect(conversationTitle({ contact: null, profileName: null })).toBe("Tanpa nama");
  });

  it("describes messages without text", () => {
    expect(kindLabel({ kind: "DOCUMENT", media: { fileName: "surat.pdf" } })).toBe("Dokumen: surat.pdf");
    expect(kindLabel({ kind: "UNSUPPORTED", providerType: "location" })).toBe("Lokasi");
    expect(kindLabel({ kind: "UNSUPPORTED", providerType: "baru" })).toBe("Jenis pesan ini belum didukung");
    expect(previewText({ lastMessage: { direction: "OUTBOUND", kind: "IMAGE", text: null, occurredAt: "" } })).toBe("Tim: Gambar");
  });

  it("merges refreshes and older pages into one ordered history", () => {
    const shown = mergeMessages([], [message("b", 2, { status: "SENT" }), message("a", 1)]);
    const refreshed = mergeMessages(shown, [message("c", 3), message("b", 2, { status: "READ" })]);
    expect(mergeMessages(refreshed, [message("0", 0)]).map(({ id, status }) => [id, status])).toEqual([["0", undefined], ["a", undefined], ["b", "READ"], ["c", undefined]]);
  });

  it("gives every failure a reason the agent can act on", () => {
    const author = { id: "a", name: "Ani" };
    expect(failureOf(message("1", 1, { status: "FAILED", author, failureCode: "131047" }))).toContain("template");
    expect(failureOf(message("1", 1, { status: "FAILED", author, failureCode: "999" }))).toContain("kode 999");
    expect(failureOf(message("1", 1, { status: "FAILED", campaign: { id: "c", name: "x" }, failureReason: "Business Account locked" }))).toBe("Business Account locked");
    expect(failureOf(message("1", 1, { status: "UNKNOWN", author }))).toContain("sebelum mengirim ulang");
    expect(failureOf(message("1", 1, { status: "READ", author }))).toBeNull();
    expect(failureText(undefined)).toBeNull();
  });

  it("shows the time left to reply", () => {
    const minute = 60_000;
    expect([24 * 60 * minute, 90 * minute, 60 * minute, 30_000, 0].map(remainingText)).toEqual([
      "Bisa membalas bebas 24 jam lagi.", "Bisa membalas bebas 1 jam 30 menit lagi.", "Bisa membalas bebas 1 jam lagi.", "Bisa membalas bebas 1 menit lagi.", "Waktu balas bebas sudah habis.",
    ]);
  });

  it("builds replies only when they are complete", () => {
    const template = { providerTemplateId: "u", name: "u", language: "id", category: "UTILITY", variables: ["1", "button.0"], body: "Halo {{1}}" };
    expect(replyFromText("  ")).toBeNull();
    expect(replyFromText("a".repeat(4_097))).toBeNull();
    expect(replyFromText(" Baik ")).toEqual({ kind: "text", body: "Baik" });
    expect(replyFromTemplate(template, { "1": "Budi" })).toBeNull();
    expect(replyFromTemplate(template, { "1": " Budi ", "button.0": "x", lain: "y" })).toEqual({ kind: "template", templateId: "u", language: "id", variables: { "1": "Budi", "button.0": "x" } });
    expect(templateText(template, { "1": "$& Budi" })).toBe("Halo $& Budi");
    expect(templateText(template, {})).toBe("Halo {{1}}");
  });

  it("repeats a key for a retry and changes it for another message", () => {
    let count = 0;
    const keys = createReplyKeys(() => `key-${count += 1}`);
    const text = (body: string) => ({ kind: "text" as const, body });
    expect([keys.keyFor(text("a")), keys.keyFor(text("a")), keys.keyFor(text("b"))]).toEqual(["key-1", "key-1", "key-2"]);
    keys.accepted();
    expect(keys.keyFor(text("b"))).toBe("key-3");
  });
});
