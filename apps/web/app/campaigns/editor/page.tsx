"use client";

import { useCallback, useEffect, useState } from "react";
import { getCampaign, listDraftCampaigns, saveDraft } from "../../../lib/campaign-api.js";
import { campaignFormFromDetail, campaignPayloadFromForm, emptyCampaignForm, withDefaultSender, type CampaignDetailView, type CampaignForm } from "../../../lib/campaign-form.js";
import { listGroups, listSegments, listTags, type NamedItem } from "../../../lib/audience-api.js";
import { listParticipantLists, type ParticipantList } from "../../../lib/participant-list-api.js";
import { listTemplates, type CatalogTemplate } from "../../../lib/template-catalog-api.js";
import { listSenders, senderLabel, type SenderOption } from "../../../lib/sender-api.js";
import { AudiencePicker } from "./audience-picker.js";
import { MessageFields } from "./message-fields.js";
import { RecipientPreview } from "./recipient-preview.js";

type Options = { tags: readonly NamedItem[]; groups: readonly NamedItem[]; segments: readonly NamedItem[]; lists: readonly ParticipantList[] };

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

export default function CampaignsPage() {
  const [drafts, setDrafts] = useState<CampaignDetailView[]>([]);
  const [templates, setTemplates] = useState<readonly CatalogTemplate[]>([]);
  const [senders, setSenders] = useState<readonly SenderOption[]>([]);
  const [options, setOptions] = useState<Options>({ tags: [], groups: [], segments: [], lists: [] });
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState<CampaignForm>(emptyCampaignForm());
  const [missingAudience, setMissingAudience] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const loadDrafts = useCallback(async () => setDrafts(await listDraftCampaigns()), []);

  useEffect(() => {
    void (async () => {
      try {
        const [, catalog, tags, groups, segments, activeSenders, lists] = await Promise.all([loadDrafts(), listTemplates(), listTags(), listGroups(), listSegments(), listSenders(), listParticipantLists()]);
        setTemplates(catalog);
        setSenders(activeSenders);
        setForm((current) => withDefaultSender(current, activeSenders));
        setOptions({ tags, groups, segments, lists });
        const requestedId = new URLSearchParams(window.location.search).get("id");
        if (requestedId) await edit(requestedId);
      } catch (cause) {
        setError(errorMessage(cause, "Data campaign gagal dimuat."));
      } finally {
        setLoading(false);
      }
    })();
    // Runs once; `edit` only uses state setters.
  }, [loadDrafts]);

  const columns = form.audienceSource === "lists" ? options.lists.find(({ id }) => id === form.audienceIds[0])?.columns ?? [] : [];

  function startNew() {
    setEditingId(undefined);
    setForm(withDefaultSender(emptyCampaignForm(), senders));
    setMissingAudience(false);
    setError("");
    setStatus("");
  }

  async function edit(id: string) {
    setError("");
    setStatus("");
    try {
      const detail = await getCampaign(id);
      setEditingId(detail.id);
      setForm(campaignFormFromDetail(detail));
      setMissingAudience(detail.audience === null);
    } catch (cause) {
      setError(errorMessage(cause, "Campaign gagal dimuat."));
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = campaignPayloadFromForm(form);
    if (result.ok === false) { setError(result.error); return; }
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const saved = await saveDraft(editingId, result.payload);
      setEditingId(saved.id);
      setMissingAudience(false);
      setStatus(`Draft "${saved.name}" tersimpan dengan ${saved.recipientCount} penerima. Persetujuan sebelumnya, jika ada, dibatalkan.`);
      await loadDrafts();
    } catch (cause) {
      setError(errorMessage(cause, "Draft campaign gagal disimpan."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main style={{ maxWidth: 960, margin: "48px auto", fontFamily: "system-ui", display: "grid", gridTemplateColumns: "240px 1fr", gap: 32 }}>
      <aside>
        <p><a href="/campaigns">← Semua campaign</a></p>
        <h2>Draft campaign</h2>
        <button onClick={startNew}>+ Draft baru</button>
        {loading ? <p aria-busy="true">Memuat…</p> : drafts.length === 0 ? <p>Belum ada draft.</p> : (
          <ul style={{ paddingLeft: 16 }}>
            {drafts.map((draft) => (
              <li key={draft.id}>
                <button type="button" onClick={() => void edit(draft.id)} aria-current={draft.id === editingId}>
                  {draft.name}
                </button>{" "}
                <small>{draft.recipientCount} penerima</small>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section>
        <h1>{editingId ? "Edit draft campaign" : "Draft campaign baru"}</h1>
        {missingAudience && <p role="alert">Draft ini dibuat sebelum pilihan audiens disimpan. Pilih ulang audiensnya sebelum menyimpan.</p>}
        <form onSubmit={save} style={{ display: "grid", gap: 16 }}>
          <label>Nama campaign<input value={form.name} maxLength={120} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>
            Sender{" "}
            <select value={form.senderId} onChange={(event) => setForm({ ...form, senderId: event.target.value })}>
              <option value="">— pilih sender —</option>
              {senders.map((sender) => <option key={sender.id} value={sender.id}>{senderLabel(sender)}</option>)}
              {form.senderId && !senders.some((sender) => sender.id === form.senderId) && <option value={form.senderId}>Sender tidak aktif ({form.senderId})</option>}
            </select>
          </label>
          {senders.length === 0 && !loading && <p role="alert">Belum ada sender aktif. Tambahkan nomor WhatsApp terlebih dahulu.</p>}
          <MessageFields form={form} templates={templates} columns={columns} onChange={setForm} />
          <AudiencePicker form={form} options={options} onChange={setForm} />
          {form.messageKind === "template" && form.templateId && <RecipientPreview form={form} />}
          <button disabled={saving}>{saving ? "Menyimpan…" : editingId ? "Simpan perubahan" : "Buat draft"}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
        {editingId && <p><a href={`/campaigns/${editingId}`}>Kirim, jadwalkan, atau lihat campaign ini</a></p>}
      </section>
    </main>
  );
}
