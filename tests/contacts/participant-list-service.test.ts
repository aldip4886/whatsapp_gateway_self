import { describe, expect, it, vi } from "vitest";
import { ParticipantListService, type NewParticipantList } from "../../src/modules/contacts/application/participant-list-service.js";

const context = { userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const };
const csv = (text: string) => ({ name: "peserta.csv", content: new TextEncoder().encode(text) });
const file = csv([
  "Nama,No WA,Pelatihan,Setuju",
  "Ari,081200000001,Excel,Ya",
  "Budi,081200000002,Excel,",
  "Citra,081200000003,Excel,Ya",
  "Dodi,081200000004,Excel,",
  "Eka,081200000005,Excel,Tidak",
  "Fani,bukan nomor,Excel,Ya",
].join("\n"));
const mapping = { phone: "No WA", name: "Nama", consent: "Setuju" };

function createHarness(activeSenderId: string | undefined = "sender-1") {
  const saved: NewParticipantList[] = [];
  const events: unknown[] = [];
  const repository = {
    // Citra opted out earlier; Dodi agreed earlier.
    consentByPhone: vi.fn(async () => new Map([["+6281200000003", "OPTED_OUT" as const], ["+6281200000004", "OPTED_IN" as const]])),
    create: vi.fn(async (input: NewParticipantList) => { saved.push(input); return { id: "list-1", consentsRecorded: 1 }; }),
    list: vi.fn(async () => []),
    remove: vi.fn(async () => true),
  };
  const service = new ParticipantListService(repository, { record: async (event) => { events.push(event); } }, activeSenderId);
  return { service, repository, saved, events };
}

describe("ParticipantListService", () => {
  it("previews a file without saving, counting who can be messaged", async () => {
    const { service, repository, events } = createHarness();

    const preview = await service.preview(context, file, mapping);

    expect(preview).toMatchObject({
      headers: ["Nama", "No WA", "Pelatihan", "Setuju"],
      mapping,
      columns: ["Nama", "Pelatihan"],
      counts: { total: 6, valid: 4, duplicate: 0, refused: 1, invalid: 1, adjusted: 4, withConsent: 2, withoutConsent: 1, optedOut: 1 },
    });
    expect(preview.rows.slice(0, 2).map((row) => row.status).sort()).toEqual(["INVALID", "REFUSED"]);
    expect(repository.create).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it("guesses the columns, and asks for them when it cannot", async () => {
    const { service } = createHarness();

    await expect(service.preview(context, file)).resolves.toMatchObject({ mapping });
    await expect(service.preview(context, csv("A,B\n1,2"))).resolves.toEqual({ headers: ["A", "B"], mapping: null, columns: [], counts: null, rows: [] });
  });

  it("saves valid participants once and audits without personal data", async () => {
    const { service, saved, events } = createHarness();

    await expect(service.create(context, { name: " Excel Januari ", file, mapping })).resolves.toEqual({ id: "list-1", name: "Excel Januari", participantCount: 4, consentsRecorded: 1 });

    expect(saved[0]).toMatchObject({ organizationId: "org-1", name: "Excel Januari", columns: ["Nama", "Pelatihan"], consent: { senderId: "sender-1", source: "Daftar peserta: Excel Januari" } });
    expect(saved[0]!.participants).toHaveLength(4);
    expect(saved[0]!.participants[0]).toEqual({ phoneE164: "+6281200000001", name: "Ari", values: { Nama: "Ari", Pelatihan: "Excel" }, statesConsent: true });
    expect(JSON.stringify(events)).not.toMatch(/Ari|\+62|Januari/);
    expect(events).toEqual([expect.objectContaining({ type: "participant-list.created" })]);
  });

  it("refuses to record consent without an active sender, and an empty list", async () => {
    const { service } = createHarness("");
    await expect(service.create(context, { name: "P", file, mapping })).rejects.toThrow("sender");
    await expect(createHarness().service.create(context, { name: "P", file: csv("Nama,No WA\nAri,x"), mapping: { phone: "No WA" } })).rejects.toThrow("no valid participants");
    await expect(createHarness().service.create(context, { name: " ", file, mapping })).rejects.toThrow("name");
  });

  it("enforces permissions", async () => {
    const { service } = createHarness();
    const analyst = { ...context, roles: ["ANALYST"] as const };

    await expect(service.preview(analyst, file)).rejects.toThrow("Permission denied");
    await expect(service.create(analyst, { name: "P", file, mapping })).rejects.toThrow("Permission denied");
    await expect(service.remove(analyst, "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb")).rejects.toThrow("Permission denied");
    await expect(service.list(analyst)).resolves.toEqual([]);
  });

  it("removes a list of the organization and reports an unknown one", async () => {
    const { service, repository, events } = createHarness();
    const id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    await service.remove(context, id);
    expect(repository.remove).toHaveBeenCalledWith("org-1", id);
    expect(events).toEqual([expect.objectContaining({ type: "participant-list.deleted" })]);

    repository.remove.mockResolvedValueOnce(false);
    await expect(service.remove(context, id)).rejects.toThrow("not found");
  });
});
