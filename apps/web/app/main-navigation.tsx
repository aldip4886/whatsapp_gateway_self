"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { loadSession, navigationFor, signOut, type SessionView } from "../lib/session-api";

const SIGN_IN_PAGE = "/login";

export function MainNavigation() {
  const pathname = usePathname();
  const [session, setSession] = useState<SessionView | null>(null);
  const [error, setError] = useState("");
  const isSignInPage = pathname === SIGN_IN_PAGE;

  useEffect(() => {
    if (isSignInPage) return;
    let isCurrent = true;
    loadSession().then((loaded) => {
      if (!isCurrent) return;
      if (!loaded) { window.location.replace(SIGN_IN_PAGE); return; }
      setSession(loaded);
      // The start page is the contact import, which not every role can use.
      const [first, ...others] = navigationFor(loaded.permissions);
      if (pathname === "/" && first && ![first, ...others].some(({ href }) => href === "/")) window.location.replace(first.href);
    }, () => { if (isCurrent) setError("Sesi gagal dimuat. Periksa koneksi ke server, lalu muat ulang halaman."); });
    return () => { isCurrent = false; };
  }, [isSignInPage, pathname]);

  async function leave() {
    setError("");
    try {
      await signOut();
      window.location.assign(SIGN_IN_PAGE);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal keluar. Coba lagi.");
    }
  }

  if (isSignInPage) return null;
  const items = navigationFor(session?.permissions ?? []);
  return (
    <header style={{ maxWidth: 960, margin: "16px auto 0", fontFamily: "system-ui" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
        <nav aria-label="Navigasi utama" style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
          {items.map(({ href, label }) => <a key={href} href={href}>{label}</a>)}
        </nav>
        {session?.member && (
          <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
            <span title={session.member.email}>{session.member.name ?? session.member.email}</span>
            <button type="button" onClick={() => void leave()}>Keluar</button>
          </span>
        )}
      </div>
      {session && items.length === 0 && <p role="status">Halaman untuk peran Anda belum tersedia. Hubungi administrator jika Anda memerlukan akses lain.</p>}
      {error && <p role="alert">{error}</p>}
    </header>
  );
}
