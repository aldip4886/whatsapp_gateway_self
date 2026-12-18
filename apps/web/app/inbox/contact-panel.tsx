"use client";

import { useCallback, useState } from "react";
import { addLabel, getContactPanel, removeLabel, type ContactPanel as Panel } from "../../lib/conversation-context-api";
import { usePolling } from "../../lib/use-polling";
import { ContactPanelView } from "./contact-panel-view";

const REFRESH_INTERVAL_MS = 30_000;

type ContactPanelProps = {
  conversationId: string;
  canEdit: boolean;
  /** Labels changed, so the conversation list and its label filter should refresh. */
  onLabelsChanged: () => void;
};

/** Mount with `key={conversationId}`. */
export function ContactPanel({ conversationId, canEdit, onLabelsChanged }: ContactPanelProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setPanel(await getContactPanel(conversationId));
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Data kontak gagal dimuat.");
    }
  }, [conversationId]);
  usePolling(refresh, REFRESH_INTERVAL_MS);

  async function change(action: () => Promise<Panel["labels"]>) {
    setIsBusy(true);
    setError("");
    try {
      const labels = await action();
      setPanel((current) => current && { ...current, labels });
      onLabelsChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Label gagal diubah.");
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <aside aria-label="Data peserta" className="card contact-panel">
      {error && <p role="alert">{error}</p>}
      {panel
        ? <ContactPanelView panel={panel} canEdit={canEdit} isBusy={isBusy} onAddLabel={(name) => void change(() => addLabel(conversationId, name))} onRemoveLabel={(labelId) => void change(() => removeLabel(conversationId, labelId))} />
        : !error && <p aria-busy="true">Memuat data peserta…</p>}
    </aside>
  );
}
