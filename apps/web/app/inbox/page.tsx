"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listAssignees, listConversations, type Assignee, type Conversation, type ConversationView } from "../../lib/inbox-api";
import { CONVERSATION_VIEWS, conversationTitle, ownerText, previewText } from "../../lib/inbox-view";
import { loadSession } from "../../lib/session-api";
import { usePolling } from "../../lib/use-polling";
import { ConversationThread } from "./conversation-thread";

const REFRESH_INTERVAL_MS = 10_000;
const SEARCH_DELAY_MS = 300;

type ListState = { conversations: readonly Conversation[]; total: number; limit: number };

type ConversationItemProps = { conversation: Conversation; memberId: string | null; isSelected: boolean; onSelect: () => void };

function ConversationItem({ conversation, memberId, isSelected, onSelect }: ConversationItemProps) {
  const isUnread = conversation.unreadCount > 0;
  return (
    <li>
      <button type="button" aria-current={isSelected} onClick={onSelect} style={{ width: "100%", textAlign: "left", padding: "8px 12px", border: 0, borderBottom: "1px solid #ddd", background: isSelected ? "#e8f0fe" : "transparent", font: "inherit", cursor: "pointer" }}>
        <span style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: isUnread ? 700 : 400 }}>
          <span>{conversationTitle(conversation)}</span>
          {isUnread && <span aria-label={`${conversation.unreadCount} pesan belum dibaca`} style={{ background: "#188038", color: "#fff", borderRadius: 10, padding: "0 8px" }}>{conversation.unreadCount}</span>}
        </span>
        <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#444" }}>{previewText(conversation)}</span>
        <small style={{ color: "#666" }}>
          {new Date(conversation.lastMessageAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })} · {ownerText(conversation.assignee, memberId)}
          {conversation.status === "RESOLVED" ? " · Selesai" : ""}
        </small>
      </button>
    </li>
  );
}

export default function InboxPage() {
  const [list, setList] = useState<ListState | null>(null);
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState<{ search: string; page: number; view: ConversationView }>({ search: "", page: 1, view: "all" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [canReply, setCanReply] = useState(false);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [assignees, setAssignees] = useState<readonly Assignee[] | null>(null);
  const [error, setError] = useState("");
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    try {
      const loaded = await listConversations(query);
      // A slower answer for an earlier search must not replace this one.
      if (request !== latestRequest.current) return;
      setList(loaded);
      setError("");
    } catch (cause) {
      if (request === latestRequest.current) setError(cause instanceof Error ? cause.message : "Daftar percakapan gagal dimuat.");
    }
  }, [query]);

  usePolling(refresh, REFRESH_INTERVAL_MS, query);
  useEffect(() => {
    const timer = setTimeout(() => setQuery((current) => current.search === searchText ? current : { ...current, search: searchText, page: 1 }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText]);
  useEffect(() => {
    setSelectedId(new URLSearchParams(window.location.search).get("c"));
    loadSession().then((session) => {
      setCanReply(session?.permissions.includes("conversation:write") ?? false);
      setMemberId(session?.member?.id ?? null);
      if (session?.permissions.includes("conversation:assign")) listAssignees().then(setAssignees, () => setAssignees([]));
    }, () => undefined);
  }, []);

  function select(id: string) {
    setSelectedId(id);
    // Reloading or sharing the address opens the same conversation.
    window.history.replaceState(null, "", `/inbox?c=${encodeURIComponent(id)}`);
  }

  const pages = list ? Math.max(1, Math.ceil(list.total / list.limit)) : 1;
  return (
    <main style={{ maxWidth: 1100, margin: "32px auto", padding: "0 16px", fontFamily: "system-ui" }}>
      <h1>Percakapan</h1>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <section aria-label="Daftar percakapan" style={{ flex: "1 1 280px", maxWidth: 360 }}>
          <div role="group" aria-label="Tampilkan" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
            {CONVERSATION_VIEWS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={query.view === value} onClick={() => setQuery({ ...query, view: value, page: 1 })} style={{ fontWeight: query.view === value ? 700 : 400 }}>{label}</button>
            ))}
          </div>
          <label>Cari nama atau nomor<br /><input type="search" value={searchText} onChange={(event) => setSearchText(event.target.value)} style={{ width: "100%" }} /></label>
          {error && <p role="alert">{error}</p>}
          {!list && !error && <p aria-busy="true">Memuat…</p>}
          {list?.conversations.length === 0 && <p>{query.search || query.view !== "all" ? "Tidak ada percakapan yang cocok." : "Belum ada percakapan. Percakapan muncul setelah peserta mengirim pesan."}</p>}
          <ul style={{ listStyle: "none", margin: "8px 0", padding: 0 }}>
            {list?.conversations.map((conversation) => <ConversationItem key={conversation.id} conversation={conversation} memberId={memberId} isSelected={conversation.id === selectedId} onSelect={() => select(conversation.id)} />)}
          </ul>
          {pages > 1 && (
            <p>
              <button type="button" disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Sebelumnya</button>{" "}
              Halaman {query.page} dari {pages}{" "}
              <button type="button" disabled={query.page >= pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Berikutnya</button>
            </p>
          )}
        </section>
        <div style={{ flex: "2 1 420px", minWidth: 0 }}>
          {selectedId ? <ConversationThread key={selectedId} conversationId={selectedId} canReply={canReply} memberId={memberId} assignees={assignees} onRead={() => void refresh()} /> : <p>Pilih percakapan untuk membacanya.</p>}
        </div>
      </div>
    </main>
  );
}
