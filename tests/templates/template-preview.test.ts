import { describe, expect, it } from "vitest";
import { renderTemplatePreview } from "../../src/modules/templates/application/template-preview.js";

describe("renderTemplatePreview", () => {
  it("renders declared variables for a personalized preview", () => {
    expect(renderTemplatePreview("Halo {{firstName}}, kode Anda {{code}}.", {
      firstName: "Ari",
      code: "A-123",
    })).toEqual({ rendered: "Halo Ari, kode Anda A-123.", missingVariables: [] });
  });

  it("renders positional placeholders used by provider templates", () => {
    expect(renderTemplatePreview("Hai {{1}}, pesanan {{ 2 }} siap. {{1}}", { "1": "Ari" })).toEqual({
      rendered: "Hai Ari, pesanan {{ 2 }} siap. Ari",
      missingVariables: ["2"],
    });
  });

  it("renders named placeholders that start with an underscore", () => {
    expect(renderTemplatePreview("Kode {{_code}}", { _code: "X1" })).toEqual({ rendered: "Kode X1", missingVariables: [] });
  });

  it("preserves missing placeholders and reports every missing variable once", () => {
    expect(renderTemplatePreview("Halo {{firstName}}, {{code}}, {{code}}.", {
      firstName: "Ari",
    })).toEqual({ rendered: "Halo Ari, {{code}}, {{code}}.", missingVariables: ["code"] });
  });
});
