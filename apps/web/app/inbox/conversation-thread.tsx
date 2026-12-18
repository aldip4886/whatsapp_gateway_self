"use client";

import { useEffect, useRef, useState } from "react";
import { getThread, markRead, type Assignee, type Conversation, type Thread, type ThreadMessage } from "../../lib/inbox-api";
import { conversationTitle, mergeMessages } from "../../lib/inbox-view";
import { usePolling } from "../../lib/use-polling";
import { AssignmentBar } from "./assignment-bar";
import { MessageBubble } from "./message-bubble";
import { NoteComposer } from "./note-composer";
import { ReplyComposer } from "./reply-composer";

const REFRESH_INTERVAL_MS = 5_000;
/** Closer to the end than this counts as reading the newest messages. */
const NEAR_END_PX = 80;

type ConversationThreadProps = {
  conversationId: string;
  canReply: boolean;
  memberId: string | null;
  /** Null when the reader may not assign. */
  assignees: readonly Assignee[] | null;
  /** The conversation list should refresh: messages were read, or its owner or status changed. */
  onRead: () => void;
};

/** Mount with `key={conversationId}`: every conversation starts with fresh state. */
export function ConversationThread({ conversationId, canReply, memberId, assignees, onRead }: ConversationThreadProps) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<readonly ThreadMessage[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const hasLoaded = useRef(false);
  const followsEnd = useRef(true);
  /** Counts owner and status changes, so a refresh that started before one cannot undo it. */
  const changes = useRef(0);
  const newestId = messages.at(-1)?.id;

  usePolling(async () => {
    try {
      const changesBefore = changes.current;
      const loaded = await getThread(conversationId);
      setThread((current) => changes.current !== changesBefore && current ? { ...loaded, conversation: { ...loaded.conversation, assignee: current.conversation.assignee, status: current.conversation.status } } : loaded);
      setMessages((current) => mergeMessages(current, loaded.messages));
      // Later refreshes only bring newer messages; the older pages keep their own position.
      if (!hasLoaded.current) setOlderCursor(loaded.nextCursor);
      hasLoaded.current = true;
      setError("");
      const { unreadCount, inboundCount } = loaded.conversation;
      if (unreadCount > 0) {
        await markRead(conversationId, inboundCount);
        onRead();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Percakapan gagal dimuat.");
    }
  }, REFRESH_INTERVAL_MS);

  useEffect(() => {
    if (followsEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [newestId]);

  async function loadOlder() {
    if (!olderCursor) return;
    setLoadingOlder(true);
    try {
      const older = await getThread(conversationId, olderCursor);
      setMessages((current) => mergeMessages(older.messages, current));
      setOlderCursor(older.nextCursor);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Pesan lama gagal dimuat.");
    } finally {
      setLoadingOlder(false);
    }
  }

  function applyChange(change: Partial<Pick<Conversation, "assignee" | "status">>) {
    changes.current += 1;
    setThread((current) => current && { ...current, conversation: { ...current.conversation, ...change } });
    onRead();
  }

  function showSent(reply: ThreadMessage) {
    followsEnd.current = true;
    setMessages((current) => mergeMessages(current, [reply]));
  }

  if (!thread) return error ? <p role="alert">{error}</p> : <p aria-busy="true">Memuat percakapan…</p>;
  const { conversation, replyWindow } = thread;
  return (
    <section aria-label={`Percakapan dengan ${conversationTitle(conversation)}`} style={{ display: "grid", gap: 12 }}>
      <header className="thread-header">
        <h2 style={{ margin: 0 }}>{conversationTitle(conversation)}</h2>
        <small>{conversation.contact?.phoneE164 ?? "Nomor tidak dibagikan WhatsApp"}</small>
        <AssignmentBar conversation={conversation} memberId={memberId} assignees={assignees} canResolve={canReply} onChanged={applyChange} />
      </header>
      {error && <p role="alert">{error} Mencoba lagi otomatis.</p>}
      <ol
        ref={list}
        tabIndex={0}
        aria-label="Riwayat pesan"
        onScroll={(event) => { const { scrollHeight, scrollTop, clientHeight } = event.currentTarget; followsEnd.current = scrollHeight - scrollTop - clientHeight < NEAR_END_PX; }}
        className="thread"
      >
        {olderCursor && <li style={{ justifySelf: "center" }}><button type="button" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Memuat…" : "Muat pesan lebih lama"}</button></li>}
        {messages.map((message) => <MessageBubble key={message.id} message={message} />)}
      </ol>
      {canReply && <ReplyComposer conversationId={conversationId} hasPhoneNumber={conversation.contact !== null} remainingMs={replyWindow.remainingMs} onSent={showSent} />}
      {canReply && <NoteComposer conversationId={conversationId} onAdded={showSent} />}
    </section>
  );
}
