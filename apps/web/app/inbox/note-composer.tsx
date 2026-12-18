"use client";

import { useState, type FormEvent } from "react";
import { addNote } from "../../lib/conversation-context-api";
import type { ThreadMessage } from "../../lib/inbox-api";

const MAX_NOTE_LENGTH = 2_000;

/** Writes an internal note. It uses its own endpoint, which cannot send anything to the participant. */
export function NoteComposer({ conversationId, onAdded }: { conversationId: string; onAdded: (note: ThreadMessage) => void }) {
  const [text, setText] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    setIsBusy(true);
    setError("");
    try {
      onAdded(await addNote(conversationId, text));
      setText("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Catatan gagal disimpan.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <form className="note-composer" onSubmit={(event) => void submit(event)}>
      <label>
        Catatan internal <small>(hanya terlihat oleh tim, tidak dikirim ke peserta)</small>
        <textarea value={text} maxLength={MAX_NOTE_LENGTH} placeholder="Contoh: sudah ditelepon, minta jadwal ulang." onChange={(event) => setText(event.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <p style={{ margin: 0 }}><button type="submit" disabled={isBusy || !text.trim()}>{isBusy ? "Menyimpan…" : "Simpan catatan"}</button></p>
    </form>
  );
}
