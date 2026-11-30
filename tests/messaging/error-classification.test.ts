import { describe, expect, it } from "vitest";
import { classifyProviderError } from "../../src/modules/messaging/application/error-classification.js";

describe("classifyProviderError", () => {
  it.each([
    ["request timeout", "TRANSIENT"],
    ["rate limit exceeded", "PROVIDER_LIMIT"],
    ["consent rejected", "POLICY_CONSENT"],
    ["invalid template", "VALIDATION"],
    ["unknown provider error", "PERMANENT"],
  ])("classifies %s as %s", (message, expected) => {
    expect(classifyProviderError(new Error(message))).toBe(expected);
  });
});
