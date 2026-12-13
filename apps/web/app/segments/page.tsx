"use client";

import { useCallback, useEffect, useState } from "react";
import { listGroups, listSegments, listTags, saveSegment, type NamedItem } from "../../lib/audience-api.js";
import { emptySegmentForm, segmentFormFromSegment, segmentPayloadFromForm, type SavedSegmentView, type SegmentForm } from "../../lib/segment-form.js";
import { FieldRulesEditor } from "./field-rules-editor.js";

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function toggled(ids: readonly string[], id: string, checked: boolean): string[] {
  return checked ? [...ids, id] : ids.filter((item) => item !== id);
}

function Checklist({ legend, items, selected, onChange }: { legend: string; items: readonly NamedItem[]; selected: readonly string[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      {items.length === 0 ? <p>Belum ada.</p> : items.map((item) => (
        <label key={item.id} style={{ display: "block" }}>
          <input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => onChange(toggled(selected, item.id, event.target.checked))} />
          {item.name}
        </label>
      ))}
    </fieldset>
  );
}

export default function SegmentsPage() {
  const [segments, setSegments] = useState<SavedSegmentView[]>([]);
  const [tags, setTags] = useState<readonly NamedItem[]>([]);
  const [groups, setGroups] = useState<readonly NamedItem[]>([]);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState<SegmentForm>(emptySegmentForm());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const loadSegments = useCallback(async () => setSegments(await listSegments()), []);

  useEffect(() => {
    void (async () => {
      try {
        const [, tagList, groupList] = await Promise.all([loadSegments(), listTags(), listGroups()]);
        setTags(tagList);
        setGroups(groupList);
      } catch (cause) {
        setError(errorMessage(cause, "Data segment gagal dimuat."));
      } finally {
        setLoading(false);
      }
    })();
  }, [loadSegments]);

  function select(segment: SavedSegmentView | undefined) {
    setEditingId(segment?.id);
    setForm(segment ? segmentFormFromSegment(segment) : emptySegmentForm());
    setError("");
    setStatus("");
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = segmentPayloadFromForm(form);
    if (result.ok === false) { setError(result.error); return; }
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const saved = await saveSegment(editingId, result.payload);
      setEditingId(saved.id);
      setStatus(`Segment "${saved.name}" tersimpan. Campaign yang sudah dibuat tidak berubah; anggota dihitung ulang saat draft disimpan.`);
      await loadSegments();
    } catch (cause) {
      setError(errorMessage(cause, "Segment gagal disimpan."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main style={{ maxWidth: 960, margin: "48px auto", fontFamily: "system-ui", display: "grid", gridTemplateColumns: "240px 1fr", gap: 32 }}>
      <aside>
        <h2>Segment</h2>
        <button onClick={() => select(undefined)}>+ Segment baru</button>
        {loading ? <p aria-busy="true">Memuat…</p> : segments.length === 0 ? <p>Belum ada segment.</p> : (
          <ul style={{ paddingLeft: 16 }}>
            {segments.map((segment) => (
              <li key={segment.id}>
                <button type="button" onClick={() => select(segment)} aria-current={segment.id === editingId}>{segment.name}</button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section>
        <h1>{editingId ? "Edit segment" : "Segment baru"}</h1>
        <form onSubmit={save} style={{ display: "grid", gap: 16 }}>
          <label>Nama segment<input value={form.name} maxLength={80} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <fieldset>
            <legend>Kecocokan</legend>
            <label><input type="radio" name="match" checked={form.match === "ANY"} onChange={() => setForm({ ...form, match: "ANY" })} />Salah satu aturan (ANY)</label>{" "}
            <label><input type="radio" name="match" checked={form.match === "ALL"} onChange={() => setForm({ ...form, match: "ALL" })} />Semua aturan (ALL)</label>
          </fieldset>
          <Checklist legend="Tag" items={tags} selected={form.tagIds} onChange={(tagIds) => setForm({ ...form, tagIds })} />
          <Checklist legend="Grup" items={groups} selected={form.groupIds} onChange={(groupIds) => setForm({ ...form, groupIds })} />
          <FieldRulesEditor rules={form.fieldRules} onChange={(fieldRules) => setForm({ ...form, fieldRules })} />
          <button disabled={saving}>{saving ? "Menyimpan…" : editingId ? "Simpan perubahan" : "Buat segment"}</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
      </section>
    </main>
  );
}
