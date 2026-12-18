import type { ConsentPolicy } from "../../contacts/domain/types.js";
import type { TemplateDispatchValidator } from "../../templates/application/template-catalog.js";
import type { ApprovedTemplate } from "../../templates/domain/types.js";
import { isReplyWindowOpen, type ReplyBlock, type ReplyMessage, type ReplyTarget } from "../domain/reply.js";

export type ReplyPermit = { allowed: true; recipient: { phoneE164: string }; template?: ApprovedTemplate } | { allowed: false; reason: ReplyBlock };

/**
 * Decides whether a reply may be sent now. Checked when an agent sends it and
 * again by the worker, because the window, consent and templates can change in between.
 *
 * Free text inside the window answers the customer and needs no marketing
 * consent. A template can start the contact, so it respects an opt-out, and a
 * marketing template needs consent like a campaign.
 */
export class ReplyPolicy {
  constructor(private readonly dependencies: { consent: ConsentPolicy; templates: TemplateDispatchValidator }) {}

  /** Throws TemplateCatalogError when the template cannot be used as given. */
  async check(message: ReplyMessage, target: ReplyTarget, now: Date): Promise<ReplyPermit> {
    const { organizationId, senderId, contact } = target;
    if (!target.isSenderActive) return refuse("SENDER_UNAVAILABLE");
    if (!contact) return refuse("NO_PHONE_NUMBER");
    const recipient = { phoneE164: contact.phoneE164 };
    if (message.kind === "text") {
      return isReplyWindowOpen(target.lastInboundAt, now) ? { allowed: true, recipient } : refuse("WINDOW_CLOSED");
    }
    const template = await this.dependencies.templates.validateForDispatch({
      organizationId,
      templateId: message.templateId,
      language: message.language,
      variables: message.variables,
    });
    if (template.category === "AUTHENTICATION") return refuse("TEMPLATE_UNAVAILABLE");
    const consent = await this.dependencies.consent.check({ organizationId, senderId, recipientId: contact.id });
    if (!consent.eligible && consent.reason === "SUPPRESSED") return refuse("OPTED_OUT");
    if (!consent.eligible && template.category === "MARKETING") return refuse("NO_MARKETING_CONSENT");
    return { allowed: true, recipient, template };
  }
}

function refuse(reason: ReplyBlock): ReplyPermit {
  return { allowed: false, reason };
}
