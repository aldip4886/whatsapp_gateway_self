import { apiErrorMessage } from "./api-error.js";

export type SessionView = {
  /** Null for the development session, which belongs to no member. */
  member: { id: string; email: string; name: string | null } | null;
  roles: readonly string[];
  permissions: readonly string[];
};

export const GOOGLE_SIGN_IN_URL = "/api/v1/auth/google/start";

/** The signed-in user, or null when there is no valid session. */
export async function loadSession(fetcher: typeof fetch = fetch): Promise<SessionView | null> {
  const response = await fetcher("/api/v1/auth/session", { credentials: "include", cache: "no-store" });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Sesi gagal dimuat."));
  return (await response.json()) as SessionView;
}

export async function signOut(fetcher: typeof fetch = fetch): Promise<void> {
  const response = await fetcher("/api/v1/auth/sign-out", { method: "POST", credentials: "include" });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Gagal keluar. Coba lagi."));
}

const SIGN_IN_ERRORS: ReadonlyMap<string, string> = new Map([
  ["refused", "Akun Google ini tidak bisa dipakai untuk masuk. Pastikan Anda memilih akun yang diundang, atau hubungi administrator."],
  ["expired", "Proses masuk sudah kedaluwarsa atau dibuka dari browser lain. Silakan coba lagi."],
  ["cancelled", "Proses masuk dibatalkan."],
  ["busy", "Terlalu banyak percobaan masuk. Tunggu satu menit, lalu coba lagi."],
  ["unavailable", "Google atau gateway sedang bermasalah. Coba lagi beberapa saat; jika berulang, hubungi administrator."],
  ["not-configured", "Masuk dengan Google belum diatur di server ini. Hubungi administrator."],
]);

/** The message for `?error=` on the sign-in page; unknown codes get a general one. */
export function signInErrorMessage(code: string | null): string | null {
  return code ? SIGN_IN_ERRORS.get(code) ?? "Gagal masuk. Silakan coba lagi." : null;
}

type NavigationItem = { href: string; label: string; permission: string; icon: string };

const NAVIGATION: readonly NavigationItem[] = [
  { href: "/", label: "Dashboard", permission: "analytics:read", icon: "▦" },
  { href: "/inbox", label: "Percakapan", permission: "conversation:read", icon: "✉" },
  { href: "/import", label: "Import kontak", permission: "contact:write", icon: "⇪" },
  { href: "/participants", label: "Daftar peserta", permission: "contact:write", icon: "☰" },
  { href: "/contacts", label: "Kontak", permission: "contact:read", icon: "☏" },
  { href: "/campaigns", label: "Campaign", permission: "campaign:read", icon: "➤" },
  { href: "/segments", label: "Segment", permission: "contact:read", icon: "◎" },
  { href: "/templates", label: "Katalog template", permission: "template:read", icon: "❏" },
  { href: "/team", label: "Tim", permission: "admin:write", icon: "♟" },
];

/** Hides pages the user cannot use; the API enforces the permissions. */
export function navigationFor(permissions: readonly string[]): readonly NavigationItem[] {
  return NAVIGATION.filter(({ permission }) => permissions.includes(permission));
}
