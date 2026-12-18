import { useState, type FormEvent } from "react";
import type { ContactPanel } from "../../lib/conversation-context-api";
import { campaignStatusText, consentText } from "../../lib/inbox-view";

type ContactPanelViewProps = {
  panel: ContactPanel;
  /** Whether the reader may change labels. Consent is never changed here. */
  canEdit: boolean;
  isBusy?: boolean;
  onAddLabel: (name: string) => void;
  onRemoveLabel: (labelId: string) => void;
};

/** Everything from the server is rendered as text. */
export function ContactPanelView({ panel, canEdit, isBusy = false, onAddLabel, onRemoveLabel }: ContactPanelViewProps) {
  const [labelName, setLabelName] = useState("");
  const { contact, consent, labels, campaigns } = panel;

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = labelName.trim();
    if (!name) return;
    onAddLabel(name);
    setLabelName("");
  }

  return (
    <>
      <h2>Data peserta</h2>
      <dl>
        <dt><h3>Nama</h3></dt>
        <dd>{contact?.name ?? panel.profileName ?? "Tanpa nama"}</dd>
        <dt><h3>Nomor</h3></dt>
        <dd>{contact?.phoneE164 ?? "Tidak dibagikan WhatsApp"}</dd>
        <dt><h3>Persetujuan</h3></dt>
        <dd>
          <span className={`chip ${consent?.status === "OPTED_IN" ? "green" : consent ? "red" : ""}`}>{consentText(consent)}</span>
        </dd>
      </dl>
      <section aria-label="Label">
        <h3>Label</h3>
        {labels.length === 0 && <p style={{ margin: 0 }}>Belum ada label.</p>}
        <ul className="label-list">
          {labels.map((label) => (
            <li key={label.id} className="chip blue">
              {label.name}
              {canEdit && <button type="button" disabled={isBusy} aria-label={`Hapus label ${label.name}`} onClick={() => onRemoveLabel(label.id)}>×</button>}
            </li>
          ))}
        </ul>
        {canEdit && contact && (
          <form onSubmit={submit} style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <input aria-label="Label baru" value={labelName} maxLength={60} placeholder="Tambah label" onChange={(event) => setLabelName(event.target.value)} />
            <button type="submit" disabled={isBusy || !labelName.trim()}>Tambah</button>
          </form>
        )}
      </section>
      <section aria-label="Riwayat campaign">
        <h3>Riwayat campaign</h3>
        {campaigns.length === 0 && <p style={{ margin: 0 }}>Belum pernah menerima campaign.</p>}
        <ol className="campaign-history">
          {campaigns.map(({ campaign, status, at }) => (
            <li key={campaign.id}>
              <strong>{campaign.name}</strong>
              <br />
              <small>{campaignStatusText(status)} · <time dateTime={at}>{new Date(at).toLocaleDateString("id-ID", { dateStyle: "medium" })}</time></small>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
