import { AccountAlerts } from "./account-alerts";
import { MainNavigation } from "./main-navigation";

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>
        <MainNavigation />
        <AccountAlerts />
        {children}
      </body>
    </html>
  );
}
