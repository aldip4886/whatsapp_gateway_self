"use client";

import { useCallback, useEffect, useState } from "react";
import { getCampaign, listDraftCampaigns, saveDraft } from "../../lib/campaign-api.js";
import { campaignFormFromDetail, campaignPayloadFromForm, emptyCampaignForm, type CampaignDetailView, type CampaignForm } from "../../lib/campaign-form.js";
import { listGroups, listSegments, listTags, type NamedItem } from "../../lib/audience-api.js";
import { listTemplates, type CatalogTemplate } from "../../lib/template-catalog-api.js";
import { AudiencePicker } from "./audience-picker.js";
import { MessageFields } from "./message-fields.js";

type Options = { tags: readonly NamedItem[]; groups: readonly NamedItem[]; segments: readonly NamedItem[] };

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

export default function CampaignsPage() {
  const [drafts, setDrafts] = useState<CampaignDetailView[]>([]);
  const [templates, setTemplates] = useState<readonly CatalogTemplate[]>([]);
  const [options, setOptions] = useState<Options>({ tags: [], groups: [], segments: [] });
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
        const [, catalog, tags, groups, segments] = await Promise.all([loadDrafts(), listTemplates(), listTags(), listGroups(), listSegments()]);
        setTemplates(catalog);
        setOptions({ tags, groups, segments });
      } catch (cause) {
        setError(errorMessage(cause, "Data campaign gagal dimuat."));
      } finally {
        setLoading(false);
      }
    })();
  }, [loadDrafts]);

  function startNew() {
    setEditingId(undefined);
    setForm(emptyCampaignForm());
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
          <label>Sender ID (UUID sender aktif)<input value={form.senderId} onChange={(event) => setForm({ ...form, senderId: event.target.value })} /></label>
          <MessageFields form={form} templates={templates} onChange={setForm} />
          <AudiencePicker form={form} options={options} onChange={setForm} />
          <button disabled={saving}>{saving ? "Menyimpan…" : editingId ? "Simpan perubahan" : "Buat draft"}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
      </section>
    </main>
  );
}
