"use client";

import { useState } from "react";
import type { ParticipantList } from "../../lib/participant-list-api.js";

type Props = {
  lists: readonly ParticipantList[];
  disabled: boolean;
  onRemove: (id: string) => void;
};

export function SavedLists({ lists, disabled, onRemove }: Props) {
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  return (
    <section>
      <h2>Daftar tersimpan</h2>
      {lists.length === 0 ? <p>Belum ada daftar peserta.</p> : (
        <ul style={{ display: "grid", gap: 8, paddingLeft: 16 }}>
          {lists.map((list) => (
            <li key={list.id}>
              <strong>{list.name}</strong> — {list.participantCount} peserta, {new Date(list.createdAt).toLocaleDateString("id-ID", { dateStyle: "long" })}{" "}
              {confirmingId === list.id ? (
                <>
                  <button type="button" disabled={disabled} onClick={() => { setConfirmingId(null); onRemove(list.id); }}>Ya, hapus &quot;{list.name}&quot;</button>{" "}
                  <button type="button" onClick={() => setConfirmingId(null)}>Batal</button>
                </>
              ) : (
                <button type="button" disabled={disabled} aria-label={`Hapus daftar ${list.name}`} onClick={() => setConfirmingId(list.id)}>Hapus</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
