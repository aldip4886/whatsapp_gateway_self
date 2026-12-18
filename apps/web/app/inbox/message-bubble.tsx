import type { ThreadMessage } from "../../lib/inbox-api";
import { failureOf, kindLabel, statusLabel } from "../../lib/inbox-view";

function sentBy(message: ThreadMessage): string {
  if (message.direction === "INBOUND") return "Peserta";
  if (message.direction === "NOTE") return `Catatan internal · ${message.author?.name ?? "Tim"}`;
  if (message.campaign) return `Campaign ${message.campaign.name}`;
  return message.author?.name ?? "Tim";
}

/** Message content comes from outside, so it is only ever rendered as text. */
export function MessageBubble({ message }: { message: ThreadMessage }) {
  const isOutbound = message.direction === "OUTBOUND";
  const isNote = message.direction === "NOTE";
  const label = kindLabel(message);
  const failure = failureOf(message);
  return (
    <li className={`bubble ${isNote ? "note" : isOutbound ? "outbound" : "inbound"}`} {...(isNote ? { "aria-label": "Catatan internal, tidak dikirim ke peserta" } : {})}>
      <small>{sentBy(message)}</small>
      {label && <p style={{ margin: "4px 0", fontStyle: "italic" }}>{label}</p>}
      {message.text && <p style={{ margin: "4px 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{message.text}</p>}
      <small>
        <time dateTime={message.occurredAt}>{new Date(message.occurredAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</time>
        {isOutbound && ` · ${statusLabel(message.status)}`}
      </small>
      {failure && <p className="bubble-failure">{failure}</p>}
    </li>
  );
}
