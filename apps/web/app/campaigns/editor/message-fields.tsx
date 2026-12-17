"use client";

import { orderedVariableKeys, withTemplate, type CampaignForm, type MediaType, type MessageKind, type TemplateVariable } from "../../../lib/campaign-form.js";
import type { CatalogTemplate } from "../../../lib/template-catalog-api.js";
import { TemplateVariableField } from "./template-variable-field.js";

type Props = {
  form: CampaignForm;
  templates: readonly CatalogTemplate[];
  /** Columns of the chosen participant list. */
  columns: readonly string[];
  onChange: (form: CampaignForm) => void;
};

const templateKey = (template: { providerTemplateId: string; language: string }) => `${template.providerTemplateId}|${template.language}`;

export function MessageFields({ form, templates, columns, onChange }: Props) {
  const approved = templates.filter((template) => template.status === "APPROVED");
  const selectedKey = form.templateId ? templateKey({ providerTemplateId: form.templateId, language: form.templateLanguage }) : "";

  function selectTemplate(key: string) {
    const template = approved.find((item) => templateKey(item) === key);
    onChange(template ? withTemplate(form, template) : { ...form, templateId: "", templateLanguage: "", variables: {} });
  }

  function setVariable(key: string, value: TemplateVariable) {
    onChange({ ...form, variables: { ...form.variables, [key]: value } });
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
            <TemplateVariableField key={key} variableKey={key} value={form.variables[key] ?? ""} columns={columns} onChange={(value) => setVariable(key, value)} />
          ))}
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
