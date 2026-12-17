"use client";

import { useEffect, useState } from "react";
import { previewRecipients, type RecipientPreview as Preview } from "../../../lib/campaign-api.js";
import { recipientPreviewFromForm, type CampaignForm } from "../../../lib/campaign-form.js";

/** Shows the template as a few recipients of the chosen audience would receive it. */
export function RecipientPreview({ form }: { form: CampaignForm }) {
  const [preview, setPreview] = useState<{ form: CampaignForm; result: Preview } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // A preview describes one exact form; any edit makes it outdated.
  const current = preview?.form === form ? preview.result : null;

  useEffect(() => { setError(""); }, [form]);

  async function run() {
    const request = recipientPreviewFromForm(form);
    if (request.ok === false) { setError(request.error); return; }
    setLoading(true);
    setError("");
    try {
      setPreview({ form, result: await previewRecipients(request.payload) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Preview gagal dibuat.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-label="Preview penerima" style={{ display: "grid", gap: 8 }}>
      <button type="button" disabled={loading} onClick={() => void run()}>{loading ? "Memuat preview…" : "Preview untuk penerima"}</button>
      {error && <p role="alert">{error}</p>}
      {/* Always rendered, so screen readers announce the result when it appears. */}
      <div aria-live="polite">
        {current && <>
          <p>Contoh dari {current.recipientCount} penerima:</p>
          {current.missingCount > 0 && <p><strong>{current.missingCount} penerima belum punya isi untuk salah satu variabel. Isi pengganti agar draft bisa disimpan.</strong></p>}
          {current.ineligibleCount > 0 && <p><strong>{current.ineligibleCount} penerima tidak akan dikirimi</strong> karena belum memberi persetujuan atau sudah berhenti berlangganan.</p>}
          {current.samples.map((sample, index) => (
            <figure key={index} style={{ margin: "0 0 8px", padding: 8, border: "1px solid #ccc" }}>
              <figcaption><small>{sample.name?.trim() || "Kontak tanpa nama"}</small></figcaption>
              <div style={{ whiteSpace: "pre-wrap" }}>{sample.rendered}</div>
            </figure>
          ))}
        </>}
      </div>
    </section>
  );
}
