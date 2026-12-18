"use client";

import { useState } from "react";
import { AssignmentError, assignConversation, setConversationStatus, type Assignee, type Conversation } from "../../lib/inbox-api";
import { ownerText } from "../../lib/inbox-view";

type AssignmentBarProps = {
  conversation: Pick<Conversation, "id" | "assignee" | "status">;
  /** The signed-in member; null for the development session. */
  memberId: string | null;
  /** Null when the reader may not assign. */
  assignees: readonly Assignee[] | null;
  canResolve: boolean;
  onChanged: (change: Partial<Pick<Conversation, "assignee" | "status">>) => void;
};

/** Who handles the conversation, with the actions the reader may take. */
export function AssignmentBar({ conversation, memberId, assignees, canResolve, onChanged }: AssignmentBarProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const { assignee, status } = conversation;

  async function run(action: () => Promise<void>) {
    setIsBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      // Show the owner who won, so the reader sees why nothing changed.
      if (cause instanceof AssignmentError) onChanged({ assignee: cause.assignee });
      setError(cause instanceof Error ? cause.message : "Perubahan gagal disimpan. Coba lagi.");
    } finally {
      setIsBusy(false);
    }
  }

  const assign = (assigneeId: string | null) => run(async () => {
    onChanged({ assignee: await assignConversation(conversation.id, { assigneeId, expectedAssigneeId: assignee?.id ?? null }) });
  });
  const changeStatus = (next: Conversation["status"]) => run(async () => {
    await setConversationStatus(conversation.id, next);
    onChanged({ status: next });
  });

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      <span className={`chip ${assignee ? "blue" : "gold"}`}>{ownerText(assignee, memberId)}</span>
      {status === "RESOLVED" && <span className="chip green">Selesai</span>}
      {assignees && !assignee && memberId && <button type="button" className="primary" disabled={isBusy} onClick={() => void assign(memberId)}>Ambil</button>}
      {assignees && (
        <select aria-label="Tugaskan ke" value="" disabled={isBusy} onChange={(event) => { if (event.target.value) void assign(event.target.value); }}>
          <option value="">Tugaskan ke…</option>
          {assignees.filter(({ id }) => id !== assignee?.id).map(({ id, name }) => <option key={id} value={id}>{name ?? "Tanpa nama"}</option>)}
        </select>
      )}
      {assignees && assignee && <button type="button" disabled={isBusy} onClick={() => void assign(null)}>Lepas</button>}
      {canResolve && (status === "OPEN"
        ? <button type="button" className="primary" disabled={isBusy} onClick={() => void changeStatus("RESOLVED")}>Tandai selesai</button>
        : <button type="button" disabled={isBusy} onClick={() => void changeStatus("OPEN")}>Buka lagi</button>)}
      {error && <p role="alert" style={{ flexBasis: "100%", margin: 0 }}>{error}</p>}
    </div>
  );
}
