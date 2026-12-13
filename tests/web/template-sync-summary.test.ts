import { describe, expect, it } from "vitest";
import { describeSyncSummary, templateStatusLabel } from "../../apps/web/lib/template-sync-summary.js";

describe("template sync summary", () => {
  it("describes every count in Indonesian", () => {
    expect(describeSyncSummary({ created: 2, updated: 1, unchanged: 5, deactivated: 1, skipped: [{ providerTemplateId: "x", language: "id", reason: "r" }] }))
      .toBe("Sinkronisasi selesai: 2 baru, 1 diperbarui, 5 tidak berubah, 1 dinonaktifkan, 1 dilewati.");
  });

  it("labels catalog statuses for operators", () => {
    expect(templateStatusLabel("APPROVED")).toBe("Disetujui");
    expect(templateStatusLabel("PENDING")).toBe("Menunggu review");
    expect(templateStatusLabel("REJECTED")).toBe("Ditolak");
    expect(templateStatusLabel("PAUSED")).toBe("Dijeda");
  });
});
