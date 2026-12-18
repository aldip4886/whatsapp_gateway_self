import "./globals.css";
import type { Metadata } from "next";
import { AccountAlerts } from "./account-alerts";
import { MainNavigation } from "./main-navigation";

export const metadata: Metadata = { title: "WhatsApp Gateway", description: "Pesan WhatsApp resmi untuk peserta pelatihan" };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>
        <MainNavigation />
        <div className="content">
          <AccountAlerts />
          {children}
        </div>
      </body>
    </html>
  );
}
