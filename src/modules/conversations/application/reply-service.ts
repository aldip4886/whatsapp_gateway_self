import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import { renderTemplatePreview } from "../../templates/application/template-preview.js";
import type { CatalogTemplate } from "../../templates/domain/types.js";
import { MAX_REPLY_LENGTH, type ConversationReply, type ReplyBlock, type ReplyMessage, type ReplyQueue, type ReplyStore } from "../domain/reply.js";
import type { ReplyPolicy } from "./reply-policy.js";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const BLOCK_MESSAGES: Readonly<Record<ReplyBlock, string>> = {
  WINDOW_CLOSED: "The 24-hour reply window is closed; send an approved template instead.",
  EXPIRED: "The reply waited too long and was not sent.",
  NO_PHONE_NUMBER: "WhatsApp has not shared this customer's phone number, so a reply cannot be sent.",
  OPTED_OUT: "This contact opted out, so a template cannot be sent.",
  NO_MARKETING_CONSENT: "This contact has not consented to marketing messages.",
  TEMPLATE_UNAVAILABLE: "This template cannot be used for replies.",
  SENDER_UNAVAILABLE: "The WhatsApp number of this conversation is not active.",
  RATE_LIMITED: "WhatsApp is limiting messages; try again later.",
  REJECTED: "WhatsApp refused the message.",
};

/** A refusal the client can recognize by its code. */
export class ReplyRefusedError extends Error {
  constructor(readonly code: ReplyBlock) {
    super(BLOCK_MESSAGES[code]);
    this.name = "ReplyRefusedError";
  }
}

export type ReplyTemplate = Pick<CatalogTemplate, "providerTemplateId" | "name" | "language" | "category" | "variables" | "body">;

export type ReplyServiceDependencies = {
  store: ReplyStore;
  queue: ReplyQueue;
  policy: Pick<ReplyPolicy, "check">;
  templates: { list(organizationId: string): Promise<readonly CatalogTemplate[]> };
  now?: () => Date;
};

/** Accepts replies from agents. The worker sends them. */
export class ReplyService {
  constructor(private readonly dependencies: ReplyServiceDependencies) {}

  async send(context: AuthorizationContext, conversationId: string, input: { key: string; message: ReplyMessage }): Promise<ConversationReply> {
    requirePermission(context, "conversation:write");
    if (!UUID.test(input.key)) throw new Error("Invalid key: it must be a UUID.");
    const { store, policy } = this.dependencies;
    const { organizationId, userId: authorId } = context;
    const target = UUID.test(conversationId) ? await store.findTarget(organizationId, conversationId) : null;
    if (!target) throw new Error("Conversation was not found.");

    const requested = checkedMessage(input.message);
    const key = input.key.toLowerCase();
    const repeated = await store.findRepeated({ conversationId, organizationId, key, message: requested });
    if (repeated) return this.enqueue(repeated);
    const permit = await policy.check(requested, target, this.dependencies.now?.() ?? new Date());
    if (!permit.allowed) throw new ReplyRefusedError(permit.reason);
    const { template } = permit;
    const message: ReplyMessage = requested.kind === "template" && template?.parameterFormat
      ? { ...requested, parameterFormat: template.parameterFormat }
      : requested;
    const text = message.kind === "text" ? message.body : template?.body === undefined ? null : renderTemplatePreview(template.body, message.variables).rendered;

    return this.enqueue(await store.create({ conversationId, organizationId, key, authorId, message, text }));
  }

  private async enqueue(result: { kind: "created" | "existing"; reply: ConversationReply } | { kind: "conflict" }): Promise<ConversationReply> {
    if (result.kind === "conflict") throw new Error("Invalid key: it was already used for another message.");
    // Also for an existing reply: the first request may have stopped before this line. The worker picks up the rest.
    if (result.reply.status === "QUEUED") {
      await this.dependencies.queue.enqueue(result.reply.id).catch((error: unknown) => {
        console.error(JSON.stringify({ event: "conversation_reply_enqueue_failed", replyId: result.reply.id, errorType: error instanceof Error ? error.name : "unknown" }));
      });
    }
    return result.reply;
  }

  /** Approved templates for agents, who have no access to the template catalog itself. */
  async listTemplates(context: AuthorizationContext): Promise<readonly ReplyTemplate[]> {
    requirePermission(context, "conversation:write");
    const templates = await this.dependencies.templates.list(context.organizationId);
    return templates
      .filter(({ status, category }) => status === "APPROVED" && category !== "AUTHENTICATION")
      .map(({ providerTemplateId, name, language, category, variables, body }) => ({
        providerTemplateId, name, language, category, variables, ...(body === undefined ? {} : { body }),
      }));
  }
}

function checkedMessage(message: ReplyMessage): ReplyMessage {
  if (message.kind === "template") return message;
  const body = message.body.trim();
  if (!body || body.length > MAX_REPLY_LENGTH) throw new Error(`Invalid message: it must have between 1 and ${MAX_REPLY_LENGTH} characters.`);
  return { kind: "text", body };
}
