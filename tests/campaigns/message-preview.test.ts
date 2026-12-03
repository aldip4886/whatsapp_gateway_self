import { describe, expect, it } from "vitest";
import { renderTemplatePreview } from "../../src/modules/campaigns/application/message-preview.js";

describe("renderTemplatePreview", () => {
  it("renders declared variables for a personalized preview", () => {
    expect(renderTemplatePreview("Halo {{firstName}}, kode Anda {{code}}.", {
      firstName: "Ari",
      code: "A-123",
    })).toEqual({ rendered: "Halo Ari, kode Anda A-123.", missingVariables: [] });
  });

  it("preserves missing placeholders and reports every missing variable once", () => {
    expect(renderTemplatePreview("Halo {{firstName}}, {{code}}, {{code}}.", {
      firstName: "Ari",
    })).toEqual({ rendered: "Halo Ari, {{code}}, {{code}}.", missingVariables: ["code"] });
  });
});
