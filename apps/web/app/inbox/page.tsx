"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listLabels } from "../../lib/conversation-context-api";
import { listAssignees, listConversations, type Assignee, type Conversation, type ConversationView, type Label } from "../../lib/inbox-api";
import { CONVERSATION_VIEWS, conversationTitle, ownerText, previewText } from "../../lib/inbox-view";
import { loadSession } from "../../lib/session-api";
import { usePolling } from "../../lib/use-polling";
import { ContactPanel } from "./contact-panel";
import { ConversationThread } from "./conversation-thread";

const REFRESH_INTERVAL_MS = 10_000;
const SEARCH_DELAY_MS = 300;

type ListState = { conversations: readonly Conversation[]; total: number; limit: number };

type ConversationItemProps = { conversation: Conversation; memberId: string | null; isSelected: boolean; onSelect: () => void };

function ConversationItem({ conversation, memberId, isSelected, onSelect }: ConversationItemProps) {
  const isUnread = conversation.unreadCount > 0;
  return (
    <li>
      <button type="button" className={`conversation-item${isUnread ? " unread" : ""}`} aria-current={isSelected} onClick={onSelect}>
        <span className="conversation-top">
          <span className="conversation-name">{conversationTitle(conversation)}</span>
          <small>{new Date(conversation.lastMessageAt).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</small>
        </span>
        <span className="conversation-preview">{previewText(conversation)}</span>
        <span className="conversation-meta">
          <span className={`chip ${conversation.assignee ? "blue" : "gold"}`}>{ownerText(conversation.assignee, memberId)}</span>
          {conversation.status === "RESOLVED" && <span className="chip green">Selesai</span>}
          {conversation.labels?.map((label) => <span key={label.id} className="chip blue">{label.name}</span>)}
          {isUnread && <span className="unread-count" aria-label={`${conversation.unreadCount} pesan belum dibaca`}>{conversation.unreadCount}</span>}
        </span>
      </button>
    </li>
  );
}

export default function InboxPage() {
  const [list, setList] = useState<ListState | null>(null);
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState<{ search: string; page: number; view: ConversationView; label: string }>({ search: "", page: 1, view: "all", label: "" });
  const [labels, setLabels] = useState<readonly Label[]>([]);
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
  const refreshLabels = useCallback(() => { listLabels().then(setLabels, () => undefined); }, []);
  useEffect(refreshLabels, [refreshLabels]);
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
    <main className="page page-wide">
      <header className="page-header">
        <div>
          <h1>Percakapan</h1>
          <p>Pesan dari peserta, dibalas bersama oleh tim.</p>
        </div>
      </header>
      <div className={`inbox${selectedId ? " with-panel" : ""}`}>
        <section aria-label="Daftar percakapan" className="card inbox-list">
          <div role="group" aria-label="Tampilkan" className="view-tabs">
            {CONVERSATION_VIEWS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={query.view === value} onClick={() => setQuery({ ...query, view: value, page: 1 })}>{label}</button>
            ))}
          </div>
          <label>Label
            <select value={query.label} onChange={(event) => setQuery({ ...query, label: event.target.value, page: 1 })}>
              <option value="">Semua label</option>
              {labels.map((label) => <option key={label.id} value={label.id}>{label.name}</option>)}
            </select>
          </label>
          <label>Cari nama atau nomor<input type="search" value={searchText} placeholder="Contoh: Agus atau 0811…" onChange={(event) => setSearchText(event.target.value)} /></label>
          {error && <p role="alert">{error}</p>}
          {!list && !error && <div role="status" aria-busy="true" aria-label="Memuat" style={{ display: "grid", gap: 8 }}>{[1, 2, 3, 4].map((key) => <div key={key} className="skeleton" style={{ height: 56 }} />)}</div>}
          {list?.conversations.length === 0 && <p>{query.search || query.label || query.view !== "all" ? "Tidak ada percakapan yang cocok." : "Belum ada percakapan. Percakapan muncul setelah peserta mengirim pesan."}</p>}
          <ul className="conversation-list">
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
        <div className="card inbox-thread">
          {selectedId ? <ConversationThread key={selectedId} conversationId={selectedId} canReply={canReply} memberId={memberId} assignees={assignees} onRead={() => void refresh()} /> : <p className="empty">Pilih percakapan di sebelah kiri untuk membacanya.</p>}
        </div>
        {selectedId && <ContactPanel key={selectedId} conversationId={selectedId} canEdit={canReply} onLabelsChanged={() => { void refresh(); refreshLabels(); }} />}
      </div>
    </main>
  );
}
