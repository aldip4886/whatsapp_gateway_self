import { describe, expect, it } from "vitest";
import { normalizePhoneE164, validateContactInput } from "../../src/modules/contacts/domain/contact.js";

describe("contact validation", () => {
  it("normalizes common phone formatting to E.164", () => {
    expect(normalizePhoneE164("+62 812-0000-0001")).toBe("+6281200000001");
  });

  it("rejects malformed phone numbers", () => {
    expect(() => normalizePhoneE164("08120000001")).toThrow();
  });

  it("rejects whitespace-only names", () => {
    expect(() => validateContactInput({ organizationId: "org-1", phone: "+628120000001", name: " " })).toThrow();
  });
});
