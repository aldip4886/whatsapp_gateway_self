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
      // The start page is the dashboard, which not every role can use.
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
  const isCurrent = (href: string) => href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">W</span>
        <span>WhatsApp Gateway<small>Layanan peserta pelatihan</small></span>
      </div>
      <nav aria-label="Navigasi utama" className="nav">
        {items.map(({ href, label, icon }) => (
          <a key={href} href={href} aria-current={isCurrent(href) ? "page" : undefined}>
            <span className="nav-icon" aria-hidden="true">{icon}</span>{label}
          </a>
        ))}
      </nav>
      {session && items.length === 0 && <p role="status">Halaman untuk peran Anda belum tersedia. Hubungi administrator jika Anda memerlukan akses lain.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="sidebar-footer">
        {session?.member
          ? <span className="user" title={session.member.email}>{session.member.name ?? session.member.email}</span>
          : session && <span className="user">Sesi pengembangan</span>}
        {session?.member && <button type="button" onClick={() => void leave()}>Keluar</button>}
      </div>
    </aside>
  );
}
