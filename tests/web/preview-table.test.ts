import { describe, expect, it } from "vitest";
import { boundedPreviewRows } from "../../apps/web/lib/preview-table.js";

describe("preview table", () => {
  it("bounds visible rows while preserving their order", () => {
    expect(boundedPreviewRows([{ rowNumber: 2 }, { rowNumber: 3 }, { rowNumber: 4 }], 2)).toEqual([{ rowNumber: 2 }, { rowNumber: 3 }]);
  });
});
