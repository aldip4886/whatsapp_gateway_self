"use client";

import { useEffect, useRef, useState } from "react";
import { describeVariableKey } from "../../lib/campaign-form";
import { ReplyError, listReplyTemplates, sendReply, type ReplyPayload, type ReplyTemplate, type ThreadMessage } from "../../lib/inbox-api";
import { MAX_REPLY_LENGTH, createReplyKeys, failureText, remainingText, replyFromTemplate, replyFromText, templateText } from "../../lib/inbox-view";

type SendResult = { ok: true } | { ok: false };

function TemplateForm({ busy, onSend }: { busy: boolean; onSend: (message: ReplyPayload) => Promise<SendResult> }) {
  const [templates, setTemplates] = useState<readonly ReplyTemplate[] | null>(null);
  const [selected, setSelected] = useState("");
  const [variables, setVariables] = useState<Readonly<Record<string, string>>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    let isCurrent = true;
    listReplyTemplates().then(
      (loaded) => { if (isCurrent) setTemplates(loaded); },
      (cause: unknown) => { if (isCurrent) setError(cause instanceof Error ? cause.message : "Template gagal dimuat."); },
    );
    return () => { isCurrent = false; };
  }, []);

  const keyOf = (template: ReplyTemplate): string => `${template.providerTemplateId}/${template.language}`;
  const template = templates?.find((candidate) => keyOf(candidate) === selected);
  const message = replyFromTemplate(template, variables);
  const preview = template && templateText(template, variables);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (message && (await onSend(message)).ok) { setSelected(""); setVariables({}); }
  }

  if (error) return <p role="alert">{error}</p>;
  if (!templates) return <p aria-busy="true">Memuat template…</p>;
  if (templates.length === 0) return <p>Belum ada template yang disetujui. Minta administrator menyinkronkan template dari Meta.</p>;
  return (
    <form onSubmit={(event) => void submit(event)} style={{ display: "grid", gap: 8 }}>
      <label>Template{" "}
        <select value={selected} onChange={(event) => { setSelected(event.target.value); setVariables({}); }}>
          <option value="">Pilih template…</option>
          {templates.map((candidate) => <option key={keyOf(candidate)} value={keyOf(candidate)}>{candidate.name} ({candidate.language})</option>)}
        </select>
      </label>
      {template?.variables.map((name) => (
        <label key={name}>{describeVariableKey(name)}<br />
          <input value={variables[name] ?? ""} onChange={(event) => setVariables({ ...variables, [name]: event.target.value })} style={{ width: "100%" }} />
        </label>
      ))}
      {preview && <p style={{ margin: 0, whiteSpace: "pre-wrap", background: "#f8f8f8", padding: 8 }}>{preview}</p>}
      <button disabled={busy || !message} style={{ justifySelf: "start" }}>{busy ? "Mengirim…" : "Kirim template"}</button>
    </form>
  );
}

type TextFormProps = { body: string; setBody: (body: string) => void; busy: boolean; onSend: (message: ReplyPayload) => Promise<SendResult> };

function TextForm({ body, setBody, busy, onSend }: TextFormProps) {
  const message = replyFromText(body);

  async function submit() {
    if (!busy && message && (await onSend(message)).ok) setBody("");
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }} style={{ display: "grid", gap: 8 }}>
      <label>Balasan<br />
        <textarea
          rows={3}
          value={body}
          maxLength={MAX_REPLY_LENGTH}
          readOnly={busy}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void submit(); } }}
          style={{ width: "100%", font: "inherit" }}
        />
      </label>
      <span><button disabled={busy || !message}>{busy ? "Mengirim…" : "Kirim"}</button>{" "}<small>Ctrl+Enter untuk mengirim</small></span>
    </form>
  );
}

type ReplyComposerProps = {
  conversationId: string;
  hasPhoneNumber: boolean;
  remainingMs: number;
  onSent: (reply: ThreadMessage) => void;
};

export function ReplyComposer({ conversationId, hasPhoneNumber, remainingMs, onSent }: ReplyComposerProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [wantsTemplate, setWantsTemplate] = useState(false);
  // Kept here, so that the draft survives switching to a template and back.
  const [body, setBody] = useState("");
  const keys = useRef(createReplyKeys());
  const isSending = useRef(false);
  const isOpen = remainingMs > 0;

  async function send(message: ReplyPayload): Promise<SendResult> {
    // State changes arrive too late for a second click in the same moment.
    if (isSending.current) return { ok: false };
    isSending.current = true;
    setBusy(true);
    setError("");
    try {
      onSent(await sendReply(conversationId, { key: keys.current.keyFor(message), message }));
      keys.current.accepted();
      return { ok: true };
    } catch (cause) {
      const reason = cause instanceof ReplyError ? failureText(cause.code) ?? cause.message : "Koneksi ke server terputus. Tekan kirim lagi; pesan tidak akan terkirim dua kali.";
      setError(reason);
      return { ok: false };
    } finally {
      isSending.current = false;
      setBusy(false);
    }
  }

  if (!hasPhoneNumber) return <p>{failureText("NO_PHONE_NUMBER")}</p>;
  return (
    <section aria-label="Balas" style={{ borderTop: "1px solid #ccc", paddingTop: 12, display: "grid", gap: 8 }}>
      <p style={{ margin: 0 }}>
        <small>{remainingText(remainingMs)}{!isOpen && " Pilih template untuk menghubungi peserta lagi."}</small>{" "}
        {isOpen && <button type="button" onClick={() => setWantsTemplate(!wantsTemplate)}>{wantsTemplate ? "Tulis balasan" : "Pakai template"}</button>}
      </p>
      {error && <p role="alert" style={{ margin: 0, color: "#b00020" }}>{error}</p>}
      {isOpen && !wantsTemplate ? <TextForm body={body} setBody={setBody} busy={busy} onSend={send} /> : <TemplateForm busy={busy} onSend={send} />}
    </section>
  );
}
