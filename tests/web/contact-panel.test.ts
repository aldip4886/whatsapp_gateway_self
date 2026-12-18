import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { addLabel, addNote, getContactPanel, listLabels, removeLabel, type ContactPanel } from "../../apps/web/lib/conversation-context-api.js";
import { listConversations, type ThreadMessage } from "../../apps/web/lib/inbox-api.js";
import { campaignStatusText, consentText } from "../../apps/web/lib/inbox-view.js";

const answering = (body: unknown, status = 200) => vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
const webRequire = createRequire(new URL("../../apps/web/package.json", import.meta.url));

async function render(path: string, exportName: string, props: Record<string, unknown>): Promise<string> {
  const { createElement } = webRequire("react");
  const { renderToStaticMarkup } = webRequire("react-dom/server");
  const module = await import(path) as Record<string, unknown>;
  return renderToStaticMarkup(createElement(module[exportName], props)) as string;
}

describe("conversation context API client", () => {
  it("reads the panel, changes labels, adds notes and filters the inbox by label", async () => {
    const fetcher = answering({ labels: [] });
    await getContactPanel("c/1", fetcher);
    await addLabel("c1", "VIP", fetcher);
    await removeLabel("c1", "t/1", fetcher);
    await addNote("c1", "Sudah ditelepon", fetcher);
    await listLabels(fetcher);
    await listConversations({ search: "", page: 1, label: "t1" }, fetcher);

    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method ?? "GET", init?.body])).toEqual([
      ["/api/v1/conversations/c%2F1/contact", "GET", undefined],
      ["/api/v1/conversations/c1/labels", "POST", JSON.stringify({ name: "VIP" })],
      ["/api/v1/conversations/c1/labels/t%2F1", "DELETE", undefined],
      ["/api/v1/conversations/c1/notes", "POST", JSON.stringify({ text: "Sudah ditelepon" })],
      ["/api/v1/conversation-labels", "GET", undefined],
      ["/api/v1/conversations?page=1&label=t1", "GET", undefined],
    ]);
  });

  it("returns a created note as a note in the history", async () => {
    const note = await addNote("c1", "x", answering({ id: "n1", text: "x", author: { id: "a", name: "Ani" }, occurredAt: "2026-12-19T03:00:00.000Z" }, 201));
    expect(note).toMatchObject({ id: "n1", direction: "NOTE" });
  });

  it("shows the API's reason when a change is refused", async () => {
    await expect(addLabel("c1", "VIP", answering({ error: "Conversation has no phone number yet." }, 422))).rejects.toThrow("no phone number");
  });
});

describe("contact panel wording", () => {
  it("names consent and campaign outcomes in Indonesian", () => {
    expect(consentText(null)).toBe("Belum ada persetujuan");
    expect(consentText({ status: "OPTED_IN", source: "import", recordedAt: "2026-12-19T03:00:00.000Z" })).toMatch(/^Setuju menerima pesan/);
    expect(consentText({ status: "OPTED_OUT", source: "whatsapp_keyword", recordedAt: "2026-12-19T03:00:00.000Z" })).toMatch(/^Berhenti berlangganan/);
    expect(campaignStatusText(null)).toBe("Belum dikirim");
    expect(campaignStatusText("DELIVERED")).toBe("Diterima");
  });
});

describe("notes and the contact panel on the page", () => {
  const script = "<script>alert(1)</script><img src=x onerror=alert(1)>";

  it("marks a note as internal, apart from messages, and renders it as text", async () => {
    const note: ThreadMessage = { id: "n1", direction: "NOTE", kind: "NOTE", text: script, author: { id: "a", name: script }, occurredAt: "2026-12-19T03:00:00.000Z" };
    const html = await render("../../apps/web/app/inbox/message-bubble.tsx", "MessageBubble", { message: note });
    expect(html).toContain("bubble note");
    expect(html).toContain("Catatan internal");
    expect(html).not.toMatch(/<script|<img/);
  });

  it("renders the panel's contact details as text and offers no consent control", async () => {
    const panel: ContactPanel = {
      conversationId: "c1",
      contact: { id: "k1", name: script, phoneE164: "+628111" },
      profileName: script,
      labels: [{ id: "t1", name: script }],
      consent: { status: "OPTED_OUT", source: script, recordedAt: "2026-12-19T03:00:00.000Z" },
      campaigns: [{ campaign: { id: "cp1", name: script }, status: "DELIVERED", at: "2026-12-19T03:00:00.000Z" }],
    };
    const html = await render("../../apps/web/app/inbox/contact-panel-view.tsx", "ContactPanelView", { panel, canEdit: true, onAddLabel: () => undefined, onRemoveLabel: () => undefined });
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toMatch(/<script|<img/);
    expect(html).toContain("+628111");
    expect(html).toContain("Berhenti berlangganan");
    expect(html).not.toMatch(/<(button|input|select)[^>]*(consent|persetujuan)/i);
  });
});
