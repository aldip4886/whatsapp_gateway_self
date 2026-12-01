import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { verifyMetaSignature } from "../../src/adapters/webhooks/meta-signature.js";
import { WebhookIntake } from "../../src/modules/webhooks/application/webhook-intake.js";

describe("webhook intake", () => {
  it("deduplicates events before enqueueing", async () => {
    const queued: string[] = [];
    const seen = new Set<string>();
    const intake = new WebhookIntake({
      events: { insertIfNew: async (event) => ({ inserted: !seen.has(event.providerEventId), eventId: (seen.add(event.providerEventId), event.providerEventId) }) },
      queue: { enqueue: async (eventId) => { queued.push(eventId); } },
    });

    const event = { provider: "whatsapp" as const, providerEventId: "event-1", payload: {} };
    await expect(intake.accept(event)).resolves.toEqual({ accepted: true, eventId: "event-1" });
    await expect(intake.accept(event)).resolves.toEqual({ accepted: false, eventId: "event-1" });
    expect(queued).toEqual(["event-1", "event-1"]);
  });

  it("re-enqueues a persisted event when the first queue attempt fails", async () => {
    let persisted = false;
    let attempts = 0;
    const intake = new WebhookIntake({
      events: { insertIfNew: async (event) => {
        const inserted = !persisted;
        persisted = true;
        return { inserted, eventId: event.providerEventId };
      } },
      queue: { enqueue: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("Redis unavailable");
      } },
    });
    const event = { provider: "whatsapp" as const, providerEventId: "event-retry", payload: {} };

    await expect(intake.accept(event)).rejects.toThrow("Redis unavailable");
    await expect(intake.accept(event)).resolves.toEqual({ accepted: false, eventId: "event-retry" });
    expect(attempts).toBe(2);
  });

  it("verifies Meta signatures", () => {
    const body = JSON.stringify({ hello: "world" });
    const signature = createHmac("sha256", "app-secret").update(body).digest("hex");
    expect(verifyMetaSignature(body, `sha256=${signature}`, "app-secret")).toBe(true);
    expect(verifyMetaSignature(body, "sha256=bad", "app-secret")).toBe(false);
  });
});
