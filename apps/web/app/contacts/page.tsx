"use client";

import { useEffect, useState } from "react";
import { CONTACT_PAGE_SIZE, listContacts, localPhone, type ContactPage } from "../../lib/contacts-api";
import { loadSession } from "../../lib/session-api";

const SEARCH_DELAY_MS = 300;

export default function ContactsPage() {
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const [result, setResult] = useState<ContactPage | null>(null);
  const [error, setError] = useState("");
  const [canImport, setCanImport] = useState(false);

  useEffect(() => {
    loadSession().then((session) => setCanImport(session?.permissions.includes("contact:write") ?? false), () => undefined);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setQuery((current) => current.search === searchText ? current : { search: searchText, page: 1 }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    let isCurrent = true;
    listContacts(query).then((loaded) => { if (isCurrent) { setResult(loaded); setError(""); } }, (cause: unknown) => {
      if (isCurrent) setError(cause instanceof Error ? cause.message : "Daftar kontak gagal dimuat.");
    });
    return () => { isCurrent = false; };
  }, [query]);

  const pages = result ? Math.max(1, Math.ceil(result.total / CONTACT_PAGE_SIZE)) : 1;
  return (
    <main className="page">
      <header className="page-header">
        <div>
          <h1>Kontak</h1>
          <p>Semua peserta yang tersimpan{result ? `: ${result.total.toLocaleString("id-ID")} kontak` : ""}.</p>
        </div>
        {canImport && <a className="button" href="/import">Import kontak</a>}
      </header>
      <section className="card" style={{ display: "grid", gap: 12 }}>
        <label style={{ maxWidth: 360 }}>Cari nama atau nomor<input type="search" value={searchText} placeholder="Contoh: Sari atau 0811…" onChange={(event) => setSearchText(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        {!result && !error && <div role="status" aria-busy="true" aria-label="Memuat" style={{ display: "grid", gap: 8 }}>{[1, 2, 3, 4, 5].map((key) => <div key={key} className="skeleton" style={{ height: 28 }} />)}</div>}
        {result?.contacts.length === 0 && <p>{query.search ? "Tidak ada kontak yang cocok." : "Belum ada kontak."}</p>}
        {result && result.contacts.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Nama</th><th scope="col">Nomor WhatsApp</th><th scope="col">Ditambahkan</th></tr></thead>
              <tbody>
                {result.contacts.map((contact) => (
                  <tr key={contact.id}>
                    <td>{contact.name ?? <span style={{ color: "var(--muted)" }}>Tanpa nama</span>}</td>
                    <td>{localPhone(contact.phoneE164)}</td>
                    <td>{new Date(contact.createdAt).toLocaleDateString("id-ID", { dateStyle: "medium" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <p style={{ display: "flex", gap: 8, alignItems: "center", margin: 0 }}>
            <button type="button" disabled={query.page <= 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>Sebelumnya</button>
            Halaman {query.page} dari {pages}
            <button type="button" disabled={query.page >= pages} onClick={() => setQuery({ ...query, page: query.page + 1 })}>Berikutnya</button>
          </p>
        )}
      </section>
    </main>
  );
}
