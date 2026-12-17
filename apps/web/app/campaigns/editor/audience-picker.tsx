"use client";

import type { NamedItem } from "../../../lib/audience-api.js";
import type { AudienceSource, CampaignForm } from "../../../lib/campaign-form.js";

type Props = {
  form: CampaignForm;
  options: Readonly<Record<Exclude<AudienceSource, "contacts">, readonly NamedItem[]>>;
  onChange: (form: CampaignForm) => void;
};

const SOURCE_LABELS: Readonly<Record<AudienceSource, string>> = { tags: "Tag", groups: "Grup", segments: "Segment", lists: "Daftar peserta", contacts: "ID kontak" };

export function AudiencePicker({ form, options, onChange }: Props) {
  function toggle(id: string, checked: boolean) {
    if (form.audienceSource === "lists") { onChange({ ...form, audienceIds: [id] }); return; }
    const audienceIds = checked ? [...form.audienceIds, id] : form.audienceIds.filter((item) => item !== id);
    onChange({ ...form, audienceIds });
  }

  return (
    <fieldset style={{ display: "grid", gap: 12 }}>
      <legend>Audiens (satu sumber)</legend>
      <div style={{ display: "flex", gap: 16 }}>
        {(Object.keys(SOURCE_LABELS) as AudienceSource[]).map((source) => (
          <label key={source}>
            <input type="radio" name="audienceSource" checked={form.audienceSource === source} onChange={() => onChange({ ...form, audienceSource: source, audienceIds: [] })} />
            {SOURCE_LABELS[source]}
          </label>
        ))}
      </div>
      {form.audienceSource === "contacts" ? (
        <label>
          ID kontak (pisahkan dengan koma atau baris baru)
          <textarea rows={4} value={form.contactIdsText} onChange={(event) => onChange({ ...form, contactIdsText: event.target.value })} />
        </label>
      ) : options[form.audienceSource].length === 0 ? (
        <p>Belum ada {SOURCE_LABELS[form.audienceSource].toLowerCase()} di organisasi ini.</p>
      ) : (
        <div style={{ display: "grid", gap: 4 }}>
          {options[form.audienceSource].map((item) => (
            <label key={item.id}>
              <input type={form.audienceSource === "lists" ? "radio" : "checkbox"} name="audienceItem" checked={form.audienceIds.includes(item.id)} onChange={(event) => toggle(item.id, event.target.checked)} />
              {item.name}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
