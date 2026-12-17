import { describe, expect, it } from "vitest";
import { assertVariablesValid, fixedMessage, personalize, type CampaignMessage } from "../../src/modules/campaigns/domain/personalization.js";

const message = (variables: Extract<CampaignMessage, { kind: "template" }>["variables"]): CampaignMessage =>
  ({ kind: "template", templateId: "welcome", language: "id", variables });

describe("campaign personalization", () => {
  it("resolves a contact name with spaces and line breaks tidied, as Meta requires", () => {
    expect(personalize(message({ "1": { field: "name" }, "2": "Senin" }), { name: "  Ari\n  Wijaya\t" })).toEqual({ variables: { "1": "Ari Wijaya" }, missing: [] });
  });

  it.each([null, undefined, "", "  "])("uses the fallback when the name is %j", (name) => {
    expect(personalize(message({ "1": { field: "name", fallback: "Bapak/Ibu" } }), { name })).toEqual({ variables: { "1": "Bapak/Ibu" }, missing: [] });
  });

  it("reports the variable when there is neither a name nor a fallback", () => {
    expect(personalize(message({ "1": { field: "name" } }), { name: null })).toEqual({ variables: {}, missing: ["1"] });
  });

  it("stores nothing for messages without contact fields", () => {
    expect(personalize(message({ "1": "Ari" }), { name: "Budi" })).toEqual({ variables: {}, missing: [] });
    expect(personalize({ kind: "text", body: "Halo" }, { name: "Budi" })).toEqual({ variables: {}, missing: [] });
  });

  it("keeps only fixed values in the shared message", () => {
    expect(fixedMessage(message({ "1": { field: "name" }, "2": "Senin" }))).toEqual({ kind: "template", templateId: "welcome", language: "id", variables: { "2": "Senin" } });
  });

  it("allows contact fields in body and header text only, with a non-blank fallback", () => {
    expect(() => assertVariablesValid(message({ "1": { field: "name" }, "header.1": { field: "name", fallback: "Anda" } }))).not.toThrow();
    expect(() => assertVariablesValid(message({ "header.image": { field: "name" } }))).toThrow("header.image");
    expect(() => assertVariablesValid(message({ "button.0": { field: "name" } }))).toThrow("button.0");
    expect(() => assertVariablesValid(message({ "1": { field: "name", fallback: " " } }))).toThrow("blank");
  });
});
