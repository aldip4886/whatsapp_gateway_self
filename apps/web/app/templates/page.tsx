"use client";

import { useCallback, useEffect, useState } from "react";
import { listTemplates, syncTemplates, type CatalogTemplate, type TemplateSyncSummary } from "../../lib/template-catalog-api.js";
import { describeSyncSummary, templateStatusLabel } from "../../lib/template-sync-summary.js";

const BODY_EXCERPT_LENGTH = 80;

function excerpt(body: string | undefined): string {
  if (!body) return "—";
  return body.length > BODY_EXCERPT_LENGTH ? `${body.slice(0, BODY_EXCERPT_LENGTH)}…` : body;
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<readonly CatalogTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<TemplateSyncSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setTemplates(await listTemplates());
    } catch (cause) {
      setError(errorMessage(cause, "Katalog template gagal dimuat."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function sync() {
    setSyncing(true);
    setError("");
    setSummary(null);
    try {
      setSummary(await syncTemplates());
      await load();
    } catch (cause) {
      setError(errorMessage(cause, "Sinkronisasi template gagal."));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <main className="page">
      <h1>Katalog template</h1>
      <p>Template WhatsApp yang dapat dipakai campaign. Sinkronisasi mengambil status, variabel, dan isi body terbaru dari Meta.</p>
      <button onClick={sync} disabled={syncing || loading}>{syncing ? "Menyinkronkan…" : "Sinkronkan dari Meta"}</button>

      {error && <p role="alert">{error} <button onClick={() => void load()} disabled={loading}>Muat ulang</button></p>}

      {summary && (
        <section role="status" aria-live="polite">
          <p>{describeSyncSummary(summary)}</p>
          {summary.skipped.length > 0 && (
            <details>
              <summary>Template yang dilewati ({summary.skipped.length})</summary>
              <ul>
                {summary.skipped.map((item) => (
                  <li key={`${item.providerTemplateId}:${item.language}`}>
                    <code>{item.providerTemplateId}</code> ({item.language}): {item.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {loading ? (
        <p aria-busy="true">Memuat katalog…</p>
      ) : templates.length === 0 && !error ? (
        <p>Katalog masih kosong. Jalankan sinkronisasi untuk mengambil template dari Meta.</p>
      ) : templates.length > 0 && (
        <div className="card table-wrap" style={{ padding: 0 }}><table>
          <thead>
            <tr><th>Nama</th><th>Bahasa</th><th>Kategori</th><th>Status</th><th>Variabel</th><th>Body</th></tr>
          </thead>
          <tbody>
            {templates.map((template) => (
              <tr key={template.id}>
                <td><code>{template.providerTemplateId}</code></td>
                <td>{template.language}</td>
                <td><span className={`chip ${template.category === "MARKETING" ? "gold" : "blue"}`}>{template.category === "MARKETING" ? "Promosi" : template.category === "UTILITY" ? "Utilitas" : template.category}</span></td>
                <td><span className={`chip ${template.status === "APPROVED" ? "green" : template.status === "REJECTED" ? "red" : "gold"}`}>{templateStatusLabel(template.status)}</span></td>
                <td>{template.variables.length === 0 ? "—" : template.variables.join(", ")}</td>
                <td title={template.body}>{excerpt(template.body)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </main>
  );
}
