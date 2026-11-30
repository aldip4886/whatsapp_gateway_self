import type { AuthorizationContext } from "../../platform/auth/rbac.js";
import { CampaignService } from "../../modules/campaigns/application/campaign-service.js";
import { ContactService } from "../../modules/contacts/application/contact-service.js";
import type { RateLimiter } from "../../platform/rate-limit.js";
import type { HealthChecks } from "../../platform/health.js";
import type { WhatsAppWebhookHttpHandler } from "../../modules/webhooks/application/http-webhook.js";

export interface RequestAuthenticator {
  authenticate(request: Request): Promise<AuthorizationContext>;
}

export type ApiDependencies = {
  authenticator: RequestAuthenticator;
  campaigns: CampaignService;
  contacts: ContactService;
  rateLimiter?: RateLimiter;
  health?: HealthChecks;
  webhook?: WhatsAppWebhookHttpHandler;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function parseJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("body must be an object");
    return value as Record<string, unknown>;
  } catch {
    throw new Error("Invalid JSON body.");
  }
}

export async function handleApiRequest(request: Request, dependencies: ApiDependencies): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health/ready" && dependencies.health) {
      const result = await dependencies.health.readiness();
      return json(result, result.ready ? 200 : 503);
    }
    if (url.pathname === "/webhooks/whatsapp" && dependencies.webhook) return dependencies.webhook.handle(request);
    const context = await dependencies.authenticator.authenticate(request);
    if (dependencies.rateLimiter && !(await dependencies.rateLimiter.allow(context.userId))) {
      return json({ error: "Rate limit exceeded" }, 429);
    }

    const dispatchMatch = url.pathname.match(/^\/api\/v1\/campaigns\/([^/]+)\/dispatch$/);
    if (request.method === "POST" && dispatchMatch) {
      const result = await dependencies.campaigns.dispatchCampaign(context, dispatchMatch[1]!);
      return json(result, 202);
    }

    const controlMatch = url.pathname.match(/^\/api\/v1\/campaigns\/([^/]+)\/(pause|resume|cancel)$/);
    if (request.method === "POST" && controlMatch) {
      const targetState = controlMatch[2] === "pause"
        ? "PAUSED"
        : controlMatch[2] === "resume"
          ? "RUNNING"
          : "CANCELLED";
      await dependencies.campaigns.transitionCampaign(context, controlMatch[1]!, targetState);
      return json({ campaignId: controlMatch[1], state: targetState }, 200);
    }

    if (request.method === "POST" && url.pathname === "/api/v1/campaigns") {
      const body = await parseJson(request);
      if (typeof body.name !== "string" || typeof body.senderId !== "string" || !Array.isArray(body.contactIds)) {
        return json({ error: "name, senderId, and contactIds are required" }, 400);
      }
      if (!body.contactIds.every((id) => typeof id === "string")) return json({ error: "contactIds must be strings" }, 400);
      if (!body.message || typeof body.message !== "object" || Array.isArray(body.message)) return json({ error: "message is required" }, 400);
      const message = body.message as Record<string, unknown>;
      if (message.kind !== "text" || typeof message.body !== "string") return json({ error: "Only text messages are currently supported for draft campaigns" }, 400);
      const draft = await dependencies.campaigns.createDraft(context, {
        name: body.name,
        senderId: body.senderId,
        contactIds: body.contactIds as string[],
        message: { kind: "text", body: message.body },
      });
      return json(draft, 201);
    }

    if (request.method === "POST" && url.pathname === "/api/v1/contacts") {
      const body = await parseJson(request);
      if (typeof body.phone !== "string") return json({ error: "phone is required" }, 400);
      const contact = await dependencies.contacts.create(context, {
        phone: body.phone,
        ...(typeof body.name === "string" ? { name: body.name } : {}),
      });
      return json(contact, 201);
    }

    return json({ error: "Not found" }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed.";
    if (message.startsWith("Authentication")) return json({ error: message }, 401);
    if (message.startsWith("Permission denied")) return json({ error: message }, 403);
    if (message.includes("not found") || message.includes("authorized organization")) return json({ error: message }, 404);
    if (message.includes("Invalid") || message.includes("required") || message.includes("E.164")) return json({ error: message }, 400);
    return json({ error: message }, 422);
  }
}
