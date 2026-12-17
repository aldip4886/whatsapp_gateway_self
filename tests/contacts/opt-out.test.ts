import { describe, expect, it } from "vitest";
import { isStopRequest } from "../../src/modules/contacts/domain/opt-out.js";

describe("isStopRequest", () => {
  it.each(["STOP", "stop", " Stop \n", "BERHENTI", "berhenti", "Unsubscribe", "Stop.", "BERHENTI!", "STOP 🙏", "berhenti,", "*STOP*"])("accepts %j", (text) => {
    expect(isStopRequest(text)).toBe(true);
  });

  it.each(["", "stop dulu ya", "Kapan pelatihan berhenti?", "jangan stop", "stop?", "🙏", "STOPPED", "non-stop", "berhenti langganan koran"])("does not accept %j", (text) => {
    expect(isStopRequest(text)).toBe(false);
  });
});
