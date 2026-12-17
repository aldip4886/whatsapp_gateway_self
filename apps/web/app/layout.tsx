import { AccountAlerts } from "./account-alerts";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>
        <nav aria-label="Navigasi utama" style={{ display: "flex", gap: 16, maxWidth: 960, margin: "16px auto 0", fontFamily: "system-ui" }}>
          <a href="/">Import kontak</a>
          <a href="/participants">Daftar peserta</a>
          <a href="/campaigns">Draft campaign</a>
          <a href="/segments">Segment</a>
          <a href="/templates">Katalog template</a>
        </nav>
        <AccountAlerts />
        {children}
      </body>
    </html>
  );
}
