import { createHash } from "node:crypto";
import { verifyMetaSignature } from "../../../adapters/webhooks/meta-signature.js";
import { WebhookIntake } from "./webhook-intake.js";

export class WhatsAppWebhookHttpHandler {
  constructor(
    private readonly intake: WebhookIntake,
    private readonly options: { verifyToken: string; appSecret: string },
  ) {}

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");
      if (mode === "subscribe" && token === this.options.verifyToken && challenge) return new Response(challenge, { status: 200 });
      return new Response("Forbidden", { status: 403 });
    }

    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    const rawBody = await request.text();
    if (!verifyMetaSignature(rawBody, request.headers.get("x-hub-signature-256") ?? undefined, this.options.appSecret)) {
      return new Response("Forbidden", { status: 403 });
    }
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }
    const providerEventId = request.headers.get("x-meta-event-id") ?? createHash("sha256").update(rawBody).digest("hex");
    const result = await this.intake.accept({ provider: "whatsapp", providerEventId, payload });
    return Response.json(result, { status: result.accepted ? 202 : 200 });
  }
}
