"use client";

import { useState } from "react";
import { previewTemplate, type TemplatePreview } from "../../lib/campaign-api.js";
import { describeVariableKey, orderedVariableKeys, withTemplate, type CampaignForm, type MediaType, type MessageKind } from "../../lib/campaign-form.js";
import type { CatalogTemplate } from "../../lib/template-catalog-api.js";

type Props = {
  form: CampaignForm;
  templates: readonly CatalogTemplate[];
  onChange: (form: CampaignForm) => void;
};

const templateKey = (template: { providerTemplateId: string; language: string }) => `${template.providerTemplateId}|${template.language}`;

export function MessageFields({ form, templates, onChange }: Props) {
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const approved = templates.filter((template) => template.status === "APPROVED");
  const selectedKey = form.templateId ? templateKey({ providerTemplateId: form.templateId, language: form.templateLanguage }) : "";

  function selectTemplate(key: string) {
    setPreview(null);
    const template = approved.find((item) => templateKey(item) === key);
    onChange(template ? withTemplate(form, template) : { ...form, templateId: "", templateLanguage: "", variables: {} });
  }

  function setVariable(key: string, value: string) {
    setPreview(null);
    onChange({ ...form, variables: { ...form.variables, [key]: value } });
  }

  async function runPreview() {
    setPreviewError("");
    try {
      setPreview(await previewTemplate({ templateId: form.templateId, language: form.templateLanguage, variables: form.variables }));
    } catch (cause) {
      setPreviewError(cause instanceof Error ? cause.message : "Preview gagal dibuat.");
    }
  }

  return (
    <fieldset style={{ display: "grid", gap: 12 }}>
      <legend>Pesan</legend>
      <label>
        Jenis pesan{" "}
        <select value={form.messageKind} onChange={(event) => onChange({ ...form, messageKind: event.target.value as MessageKind })}>
          <option value="text">Teks</option>
          <option value="template">Template WhatsApp</option>
          <option value="media">Media</option>
        </select>
      </label>

      {form.messageKind === "text" && (
        <label>Isi pesan<textarea rows={4} value={form.text} onChange={(event) => onChange({ ...form, text: event.target.value })} /></label>
      )}

      {form.messageKind === "template" && (
        <>
          <label>
            Template{" "}
            <select value={selectedKey} onChange={(event) => selectTemplate(event.target.value)}>
              <option value="">— pilih template disetujui —</option>
              {approved.map((template) => (
                <option key={template.id} value={templateKey(template)}>{template.providerTemplateId} ({template.language})</option>
              ))}
            </select>
          </label>
          {selectedKey && !approved.some((template) => templateKey(template) === selectedKey) && (
            <p role="alert">Template {form.templateId} ({form.templateLanguage}) tidak lagi disetujui. Pilih template lain.</p>
          )}
          {orderedVariableKeys(form, templates).map((key) => (
            <label key={key}>
              {describeVariableKey(key)}
              <input value={form.variables[key] ?? ""} onChange={(event) => setVariable(key, event.target.value)} />
            </label>
          ))}
          {form.templateId && <button type="button" onClick={() => void runPreview()}>Preview body</button>}
          {previewError && <p role="alert">{previewError}</p>}
          {preview && (
            <output style={{ whiteSpace: "pre-wrap", padding: 8, border: "1px solid #ccc" }}>
              {preview.rendered}
              {preview.missingVariables.length > 0 && <><br />Belum diisi: {preview.missingVariables.join(", ")}</>}
            </output>
          )}
        </>
      )}

      {form.messageKind === "media" && (
        <>
          <label>
            Jenis media{" "}
            <select value={form.mediaType} onChange={(event) => onChange({ ...form, mediaType: event.target.value as MediaType })}>
              <option value="image">Gambar</option>
              <option value="video">Video</option>
              <option value="document">Dokumen</option>
            </select>
          </label>
          <label>URL media (HTTPS)<input type="url" value={form.mediaUrl} onChange={(event) => onChange({ ...form, mediaUrl: event.target.value })} /></label>
          <label>Caption (opsional)<input value={form.caption} onChange={(event) => onChange({ ...form, caption: event.target.value })} /></label>
          {form.mediaType === "document" && (
            <label>Nama file (opsional)<input value={form.fileName} onChange={(event) => onChange({ ...form, fileName: event.target.value })} /></label>
          )}
        </>
      )}
    </fieldset>
  );
}
