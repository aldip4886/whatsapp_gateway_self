import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { WhatsAppWebhookHttpHandler } from "../../src/modules/webhooks/application/http-webhook.js";
import { WebhookIntake } from "../../src/modules/webhooks/application/webhook-intake.js";
import type { NormalizedWebhookEvent } from "../../src/modules/webhooks/domain/types.js";

function handler() {
  const events: string[] = [];
  return {
    events,
    handler: new WhatsAppWebhookHttpHandler({ accept: async (event: NormalizedWebhookEvent) => { events.push(event.providerEventId); return { accepted: true, eventId: event.providerEventId }; } } as never, { verifyToken: "verify-me", appSecret: "app-secret" }),
  };
}

describe("WhatsAppWebhookHttpHandler", () => {
  it("answers Meta verification challenges", async () => {
    const response = await handler().handler.handle(new Request("http://localhost/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=challenge-1"));
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("challenge-1");
  });

  it("rejects invalid signatures and accepts signed events", async () => {
    const { handler: webhook, events } = handler();
    const body = JSON.stringify({ entry: [] });
    const signature = createHmac("sha256", "app-secret").update(body).digest("hex");
    await expect(webhook.handle(new Request("http://localhost/webhooks/whatsapp", { method: "POST", body, headers: { "x-hub-signature-256": `sha256=${signature}` } }))).resolves.toMatchObject({ status: 202 });
    expect(events).toHaveLength(1);
    await expect(webhook.handle(new Request("http://localhost/webhooks/whatsapp", { method: "POST", body, headers: { "x-hub-signature-256": "sha256=bad" } }))).resolves.toMatchObject({ status: 403 });
  });

  it("acknowledges a duplicate delivery burst only after persistence and queueing", async () => {
    const seen = new Set<string>();
    const queueSawPersistedEvent: boolean[] = [];
    const intake = new WebhookIntake({
      events: { insertIfNew: async (event) => {
        const inserted = !seen.has(event.providerEventId);
        seen.add(event.providerEventId);
        return { inserted, eventId: event.providerEventId };
      } },
      queue: { enqueue: async (eventId) => { queueSawPersistedEvent.push(seen.has(eventId)); } },
    });
    const webhook = new WhatsAppWebhookHttpHandler(intake, { verifyToken: "verify-me", appSecret: "app-secret" });
    const body = JSON.stringify({ entry: [] });
    const signature = createHmac("sha256", "app-secret").update(body).digest("hex");
    const send = () => webhook.handle(new Request("http://localhost/webhooks/whatsapp", {
      method: "POST",
      body,
      headers: { "x-hub-signature-256": `sha256=${signature}`, "x-meta-event-id": "burst-event-1" },
    }));

    const responses = await Promise.all(Array.from({ length: 25 }, send));

    expect(responses.filter((response) => response.status === 202)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 200)).toHaveLength(24);
    expect(queueSawPersistedEvent).toHaveLength(25);
    expect(queueSawPersistedEvent.every(Boolean)).toBe(true);
  });
});
