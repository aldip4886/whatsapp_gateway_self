import { requestJson } from "./http.js";

export const MEMBER_ROLES = [
  { value: "ADMIN", label: "Administrator", description: "Semua fitur, termasuk mengatur tim." },
  { value: "CAMPAIGN_MANAGER", label: "Pengelola campaign", description: "Kontak, campaign, template, dan laporan." },
  { value: "ANALYST", label: "Analis", description: "Hanya melihat campaign, kontak, dan laporan." },
  { value: "AGENT", label: "Agen percakapan", description: "Hanya percakapan dengan peserta." },
] as const;

export type TeamMember = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  status: "INVITED" | "ACTIVE" | "DEACTIVATED";
  lastSignInAt: string | null;
};

const STATUS_LABELS: Readonly<Record<TeamMember["status"], string>> = {
  INVITED: "Diundang, belum pernah masuk",
  ACTIVE: "Aktif",
  DEACTIVATED: "Nonaktif",
};

export function statusLabel(status: TeamMember["status"]): string {
  return STATUS_LABELS[status];
}

/** API messages the team page can meet, in Indonesian; others are shown as they are. */
const API_MESSAGES: ReadonlyMap<string, string> = new Map([
  ["This email address already belongs to a team member.", "Alamat email ini sudah terdaftar sebagai anggota tim."],
  ["The last active administrator cannot be demoted or deactivated.", "Administrator aktif terakhir tidak bisa diturunkan atau dinonaktifkan. Pastikan ada administrator lain yang sudah pernah masuk."],
  ["Invalid email address.", "Alamat email tidak valid."],
  ["Permission denied: admin:write", "Hanya administrator yang bisa mengatur tim."],
]);

export function teamErrorMessage(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : "Permintaan gagal. Coba lagi.";
  return API_MESSAGES.get(message) ?? message;
}

export async function listMembers(fetcher: typeof fetch = fetch): Promise<readonly TeamMember[]> {
  const body = await requestJson<{ members: readonly TeamMember[] }>("/api/v1/team", {}, "Anggota tim gagal dimuat.", fetcher);
  return body.members;
}

export function inviteMember(input: { email: string; role: string }, fetcher: typeof fetch = fetch): Promise<TeamMember> {
  return requestJson("/api/v1/team", { method: "POST", body: JSON.stringify(input) }, "Undangan gagal disimpan.", fetcher);
}

export function changeMemberRole(memberId: string, role: string, fetcher: typeof fetch = fetch): Promise<TeamMember> {
  return requestJson(`/api/v1/team/${encodeURIComponent(memberId)}`, { method: "PATCH", body: JSON.stringify({ role }) }, "Peran gagal diubah.", fetcher);
}

export function deactivateMember(memberId: string, fetcher: typeof fetch = fetch): Promise<TeamMember> {
  return requestJson(`/api/v1/team/${encodeURIComponent(memberId)}/deactivate`, { method: "POST" }, "Anggota gagal dinonaktifkan.", fetcher);
}
