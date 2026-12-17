import { describe, expect, it } from "vitest";
import { guessMapping, normalizeParticipantPhone, readParticipants } from "../../src/modules/contacts/domain/participant-list.js";

describe("participant phone numbers", () => {
  it.each([
    ["+62 812-0000-0001", "+6281200000001", false],
    ["081200000001", "+6281200000001", true],
    ["0812 0000 0001", "+6281200000001", true],
    ["81200000001", "+6281200000001", true],
    ["6281200000001", "+6281200000001", true],
    ["+12025550123", "+12025550123", false],
  ])("reads %s as %s", (input, phoneE164, adjusted) => {
    expect(normalizeParticipantPhone(input)).toEqual({ phoneE164, adjusted });
  });

  it.each(["", "tidak ada", "+62 21", "0211234567", "8612345678901", "12025550123", "0812/0813"])("does not guess a number from %j", (input) => {
    expect(normalizeParticipantPhone(input)).toEqual({ reason: "INVALID_PHONE" });
  });

  it.each(["6.28E+12", "6,28122E+12", "8.12E+10"])("recognizes %s as a number Excel shortened", (input) => {
    expect(normalizeParticipantPhone(input)).toEqual({ reason: "SHORTENED_BY_EXCEL" });
  });
});

describe("guessMapping", () => {
  it("recognizes common Indonesian headers", () => {
    expect(guessMapping(["No", "Nama Peserta", "No. WhatsApp", "Pelatihan", "Bersedia dihubungi via WhatsApp"])).toEqual({ phone: "No. WhatsApp", name: "Nama Peserta", consent: "Bersedia dihubungi via WhatsApp" });
    expect(guessMapping(["Nama Pelatihan", "Nama", "No HP"])).toEqual({ phone: "No HP", name: "Nama" });
  });

  it("returns null when no phone column is recognizable", () => {
    expect(guessMapping(["No", "Nama", "Pelatihan"])).toBeNull();
  });
});

describe("readParticipants", () => {
  const mapping = { phone: "WA", name: "Nama", consent: "Setuju" };
  const row = (WA: string, Nama: string, Pelatihan: string, Setuju: string) => ({ WA, Nama, Pelatihan, Setuju });

  it("keeps message columns and leaves the phone and consent columns out", () => {
    const { rows, columns } = readParticipants([row("081200000001", " Ari ", " Excel ", "Ya")], mapping);

    expect(columns).toEqual(["Nama", "Pelatihan"]);
    expect(rows).toEqual([{ rowNumber: 2, status: "VALID", phoneInput: "081200000001", phoneE164: "+6281200000001", adjusted: true, name: "Ari", values: { Nama: "Ari", Pelatihan: "Excel" }, statesConsent: true }]);
  });

  it("keeps the first of repeated numbers and says whether the details differ", () => {
    const { rows } = readParticipants([
      row("+6281200000001", "Ari", "Excel", "Ya"),
      row("081200000001", "Ari", "Excel", "Ya"),
      row("081200000001", "Ari", "Python", "Ya"),
    ], mapping);

    expect(rows.map((item) => [item.status, "reason" in item ? item.reason : undefined])).toEqual([["VALID", undefined], ["DUPLICATE", "SAME_DETAILS"], ["DUPLICATE", "DIFFERENT_DETAILS"]]);
  });

  it.each(["Ya", "ya", "YES", "Setuju", "Bersedia", "1", "true"])("reads %s as consent", (value) => {
    expect(readParticipants([row("+6281200000001", "Ari", "Excel", value)], mapping).rows[0]).toMatchObject({ status: "VALID", statesConsent: true });
  });

  it.each(["", "mungkin", "-", "Ya, tapi tidak bersedia", "Ya, belum"])("does not read %j as consent", (value) => {
    expect(readParticipants([row("+6281200000001", "Ari", "Excel", value)], mapping).rows[0]).toMatchObject({ status: "VALID", statesConsent: false });
  });

  it.each(["Tidak", "no", "Tidak setuju", "0"])("leaves out a participant who answered %s", (value) => {
    expect(readParticipants([row("+6281200000001", "Ari", "Excel", value)], mapping).rows[0]).toMatchObject({ status: "REFUSED" });
  });

  it("lets a refusal win over another row with the same number", () => {
    const { rows } = readParticipants([row("+6281200000001", "Ari", "Excel", "Ya"), row("+6281200000001", "Ari", "Python", "Tidak")], mapping);

    expect(rows.map((item) => item.status)).toEqual(["REFUSED", "REFUSED"]);
  });

  it("reports unusable rows", () => {
    const { rows } = readParticipants([row("tidak ada", "Ari", "Excel", "Ya"), row("+6281200000002", "Budi", "x".repeat(1_001), "Ya")], mapping);

    expect(rows).toMatchObject([{ rowNumber: 2, status: "INVALID", reason: "INVALID_PHONE" }, { rowNumber: 3, status: "INVALID", reason: "VALUE_TOO_LONG" }]);
  });

  it("rejects a mapping to unknown or reused columns and an oversized list", () => {
    const rows = [row("+6281200000001", "Ari", "Excel", "Ya")];
    expect(() => readParticipants(rows, { phone: "Telepon" })).toThrow("Invalid column mapping");
    expect(() => readParticipants(rows, { phone: "WA", name: "WA" })).toThrow("Invalid column mapping");
    expect(() => readParticipants(Array.from({ length: 10_001 }, () => rows[0]!), mapping)).toThrow("10,000");
    expect(() => readParticipants([], mapping)).toThrow("no participants");
  });
});
