import { describe, expect, it, vi } from "vitest";
import { deleteParticipantList, listParticipantLists, previewParticipants, rowNote, saveParticipants } from "../../apps/web/lib/participant-list-api.js";

const file = { fileName: "p.csv", contentBase64: "TmFtYQ==" };
const ok = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("participant list API client", () => {
  it("previews with and without a chosen mapping", async () => {
    const fetcher = ok({ headers: ["Nama"], mapping: null });

    await expect(previewParticipants(file, undefined, fetcher)).resolves.toMatchObject({ headers: ["Nama"] });
    await previewParticipants(file, { phone: "WA" }, fetcher);

    expect(fetcher).toHaveBeenNthCalledWith(1, "/api/v1/participant-lists/preview", expect.objectContaining({ method: "POST", credentials: "include", body: JSON.stringify(file) }));
    expect(fetcher).toHaveBeenNthCalledWith(2, "/api/v1/participant-lists/preview", expect.objectContaining({ body: JSON.stringify({ ...file, mapping: { phone: "WA" } }) }));
  });

  it("saves, lists and deletes", async () => {
    const save = ok({ id: "list-1" }, 201);
    await expect(saveParticipants({ ...file, name: "P", mapping: { phone: "WA" } }, save)).resolves.toEqual({ id: "list-1" });
    await expect(listParticipantLists(ok([{ id: "list-1" }]))).resolves.toEqual([{ id: "list-1" }]);
    const remove = vi.fn(async () => new Response(null, { status: 204 }));
    await expect(deleteParticipantList("list 1", remove)).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledWith("/api/v1/participant-lists/list%201", expect.objectContaining({ method: "DELETE" }));
  });

  it("surfaces API errors", async () => {
    await expect(deleteParticipantList("x", ok({ error: "Permission denied" }, 403))).rejects.toThrow("Permission denied");
  });
});

describe("rowNote", () => {
  const base = { rowNumber: 2, phoneInput: "0812" };

  it.each([
    [{ ...base, status: "INVALID", reason: "SHORTENED_BY_EXCEL" }, /dipendekkan Excel/],
    [{ ...base, status: "INVALID", reason: "INVALID_PHONE" }, /Nomor tidak dikenali/],
    [{ ...base, status: "INVALID", reason: "VALUE_TOO_LONG" }, /terlalu panjang/],
    [{ ...base, status: "DUPLICATE", reason: "DIFFERENT_DETAILS" }, /datanya berbeda/],
    [{ ...base, status: "DUPLICATE", reason: "SAME_DETAILS" }, /sudah ada di baris sebelumnya/],
    [{ ...base, status: "REFUSED" }, /tidak bersedia/],
    [{ ...base, status: "VALID", adjusted: true, contactable: "NO_CONSENT" }, /dilengkapi.*Belum ada persetujuan/],
    [{ ...base, status: "VALID", adjusted: false, contactable: "OPTED_OUT" }, /^Pernah berhenti/],
    [{ ...base, status: "VALID", adjusted: false, contactable: "YES" }, /^Siap dikirimi/],
  ] as const)("explains %o", (row, expected) => {
    expect(rowNote(row)).toMatch(expected);
  });
});
