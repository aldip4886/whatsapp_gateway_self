import { describe, expect, it } from "vitest";
import { PrismaConsentPolicy } from "../../src/adapters/database/consent-policy.js";

const input = { organizationId: "org-1", senderId: "sender-1", recipientId: "contact-1" };

describe("PrismaConsentPolicy", () => {
  it("suppresses a recipient whose latest consent event is an opt-out", async () => {
    const policy = new PrismaConsentPolicy({ consent: { findFirst: async () => ({ id: "event-2", status: "OPTED_OUT" }) } } as never);
    await expect(policy.check(input)).resolves.toEqual({ eligible: false, reason: "SUPPRESSED" });
  });

  it("allows a recipient whose latest consent event is an opt-in", async () => {
    const requests: unknown[] = [];
    const policy = new PrismaConsentPolicy({ consent: { findFirst: async (request: unknown) => { requests.push(request); return { id: "event-2", status: "OPTED_IN" }; } } } as never);
    await expect(policy.check(input)).resolves.toEqual({ eligible: true });
    expect(requests).toEqual([{ where: { contactId: "contact-1", organizationId: "org-1", senderId: "sender-1" }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }] }]);
  });

  it("denies a recipient with no consent for the selected sender", async () => {
    const policy = new PrismaConsentPolicy({ consent: { findFirst: async () => null } } as never);
    await expect(policy.check({ ...input, senderId: "sender-2" })).resolves.toEqual({ eligible: false, reason: "NO_CONSENT" });
  });
});
