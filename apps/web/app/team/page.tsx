"use client";

import { useCallback, useEffect, useState } from "react";
import { MEMBER_ROLES, changeMemberRole, deactivateMember, inviteMember, listMembers, statusLabel, teamErrorMessage, type TeamMember } from "../../lib/team-api";

const cell = { padding: "8px 12px 8px 0", textAlign: "left", verticalAlign: "top" } as const;

function RoleOptions() {
  return <>{MEMBER_ROLES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</>;
}

type MemberRowProps = {
  member: TeamMember;
  busy: boolean;
  onRole: (role: string) => void;
  onDeactivate: () => void;
  onInviteAgain: () => void;
};

function MemberRow({ member, busy, onRole, onDeactivate, onInviteAgain }: MemberRowProps) {
  const [isConfirming, setConfirming] = useState(false);
  const isActive = member.status !== "DEACTIVATED";
  return (
    <tr>
      <td style={cell}>{member.name ?? "—"}<br /><small>{member.email}</small></td>
      <td style={cell}>
        <select aria-label={`Peran ${member.email}`} value={member.role} disabled={busy || !isActive} onChange={(event) => onRole(event.target.value)}><RoleOptions /></select>
      </td>
      <td style={cell}>
        <span className={`chip ${member.status === "ACTIVE" ? "green" : member.status === "INVITED" ? "gold" : ""}`}>{statusLabel(member.status)}</span>
        {member.lastSignInAt && <><br /><small>Terakhir masuk {new Date(member.lastSignInAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}</small></>}
      </td>
      <td style={cell}>
        {!isActive && <button type="button" disabled={busy} onClick={onInviteAgain}>Undang lagi</button>}
        {isActive && !isConfirming && <button type="button" className="danger" disabled={busy} onClick={() => setConfirming(true)}>Nonaktifkan</button>}
        {isActive && isConfirming && (
          <span role="group" aria-label={`Konfirmasi nonaktifkan ${member.email}`}>
            Anggota ini langsung keluar dari semua perangkat.{" "}
            <button type="button" className="danger" disabled={busy} onClick={() => { setConfirming(false); onDeactivate(); }}>Ya, nonaktifkan</button>{" "}
            <button type="button" onClick={() => setConfirming(false)}>Batal</button>
          </span>
        )}
      </td>
    </tr>
  );
}

export default function TeamPage() {
  const [members, setMembers] = useState<readonly TeamMember[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("AGENT");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const refresh = useCallback(async () => { setMembers(await listMembers()); }, []);
  useEffect(() => { refresh().catch((cause: unknown) => setError(teamErrorMessage(cause))); }, [refresh]);

  async function run(action: () => Promise<unknown>, done: string): Promise<boolean> {
    setBusy(true); setError(""); setStatus("");
    try {
      await action();
      await refresh();
      setStatus(done);
      return true;
    } catch (cause) {
      setError(teamErrorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function invite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => inviteMember({ email, role }), `${email} sudah diundang. Beri tahu orangnya untuk masuk dengan akun Google tersebut; gateway tidak mengirim email.`)) setEmail("");
  }

  return (
    <main className="page">
      <h1>Tim</h1>
      <form onSubmit={(event) => void invite(event)} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
        <label>Alamat email akun Google<br /><input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} style={{ minWidth: 260 }} /></label>
        <label>Peran<br /><select value={role} onChange={(event) => setRole(event.target.value)}><RoleOptions /></select></label>
        <button disabled={busy}>Undang</button>
      </form>
      <p><small>{MEMBER_ROLES.find(({ value }) => value === role)?.description}</small></p>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {members === null && !error && <p>Memuat anggota tim…</p>}
      {members?.length === 0 && <p>Belum ada anggota. Undang orang pertama di atas.</p>}
      {members && members.length > 0 && (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead><tr>{["Anggota", "Peran", "Status", "Tindakan"].map((title) => <th key={title} style={cell}>{title}</th>)}</tr></thead>
          <tbody>
            {members.map((member) => (
              <MemberRow
                key={member.id}
                member={member}
                busy={busy}
                onRole={(next) => void run(() => changeMemberRole(member.id, next), `Peran ${member.email} sudah diubah.`)}
                onDeactivate={() => void run(() => deactivateMember(member.id), `${member.email} sudah dinonaktifkan.`)}
                onInviteAgain={() => void run(() => inviteMember({ email: member.email, role: member.role }), `${member.email} sudah diundang lagi.`)}
              />
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
