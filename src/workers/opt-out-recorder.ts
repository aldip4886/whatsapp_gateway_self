import type { DatabaseClient } from "../adapters/database/prisma-client.js";
import { isStopRequest } from "../modules/contacts/domain/opt-out.js";
import type { NormalizedInboundMessage, NormalizedMarketingPreference } from "../modules/whatsapp/domain/provider.js";
import type { StoredWebhookEvent } from "./webhook-processing-worker.js";

type ConsentRequest = {
  kind: "STOP" | "RESUME";
  source: "whatsapp-keyword" | "whatsapp-marketing-preference";
  providerPhoneNumberId: string;
  phoneE164?: string;
  providerUserId?: string;
  repliedToProviderMessageId?: string;
  /** The same for every delivery of one request, so it is recorded once. */
  providerEventId: string;
};

function requestsFrom(messages: readonly NormalizedInboundMessage[], preferences: readonly NormalizedMarketingPreference[]): readonly ConsentRequest[] {
  return [
    ...messages.filter(({ text }) => text !== undefined && isStopRequest(text)).map((message): ConsentRequest => ({
      kind: "STOP",
      source: "whatsapp-keyword",
      providerPhoneNumberId: message.providerPhoneNumberId,
      ...(message.phoneE164 ? { phoneE164: message.phoneE164 } : {}),
      ...(message.providerUserId ? { providerUserId: message.providerUserId } : {}),
      ...(message.repliedToProviderMessageId ? { repliedToProviderMessageId: message.repliedToProviderMessageId } : {}),
      providerEventId: `message:${message.providerMessageId}`,
    })),
    ...preferences.map((preference): ConsentRequest => ({
      kind: preference.value,
      source: "whatsapp-marketing-preference",
      providerPhoneNumberId: preference.providerPhoneNumberId,
      ...(preference.phoneE164 ? { phoneE164: preference.phoneE164 } : {}),
      ...(preference.providerUserId ? { providerUserId: preference.providerUserId } : {}),
      providerEventId: ["preference", preference.providerPhoneNumberId, preference.phoneE164 ?? preference.providerUserId, preference.value, preference.occurredAt.getTime()].join(":"),
    })),
  ];
}

/**
 * Records opt-outs that contacts make in WhatsApp. A request to resume is only
 * audited: consent returns through an explicit opt-in, never from a webhook.
 * Returns how many requests the webhook contained.
 */
export async function recordOptOuts(
  database: DatabaseClient,
  webhook: StoredWebhookEvent,
  messages: readonly NormalizedInboundMessage[],
  preferences: readonly NormalizedMarketingPreference[],
): Promise<number> {
  const requests = requestsFrom(messages, preferences);
  for (const request of requests) {
    const sender = await database.sender.findUnique({
      where: { providerPhoneNumberId: request.providerPhoneNumberId },
      select: { id: true, organizationId: true },
    });
    const contactId = sender && await findContact(database, sender, request);
    if (!sender || !contactId) {
      console.info(JSON.stringify({
        event: "webhook_opt_out_unmatched",
        webhookEventId: webhook.id,
        source: request.source,
        request: request.kind,
        reason: sender ? "unknown_contact" : "unknown_sender",
      }));
      continue;
    }
    await recordRequest(database, webhook, request, { contactId, senderId: sender.id, organizationId: sender.organizationId });
  }
  return requests.length;
}

/**
 * An unknown number becomes a contact, so that the opt-out still applies if the
 * number is uploaded later. Without a number, the message they replied to or an
 * earlier conversation with the same user ID identifies them.
 */
async function findContact(
  database: DatabaseClient,
  { id: senderId, organizationId }: { id: string; organizationId: string },
  request: ConsentRequest,
): Promise<string | undefined> {
  if (request.phoneE164) {
    const contact = await database.contact.upsert({
      where: { organizationId_phoneE164: { organizationId, phoneE164: request.phoneE164 } },
      create: { organizationId, phoneE164: request.phoneE164 },
      update: {},
      select: { id: true },
    });
    return contact.id;
  }
  const outcome = request.repliedToProviderMessageId ? await database.messageSendOutcome.findFirst({
    where: { organizationId, providerMessageId: request.repliedToProviderMessageId },
    select: { recipientId: true },
  }) : null;
  if (outcome) return outcome.recipientId;
  if (!request.providerUserId) return undefined;
  const conversation = await database.conversation.findUnique({
    where: { senderId_providerUserId: { senderId, providerUserId: request.providerUserId } },
    select: { contactId: true },
  });
  return conversation?.contactId ?? undefined;
}

async function recordRequest(
  database: DatabaseClient,
  webhook: StoredWebhookEvent,
  request: ConsentRequest,
  subject: { contactId: string; senderId: string; organizationId: string },
): Promise<void> {
  const { contactId, senderId, organizationId } = subject;
  const details = { contactId, senderId, source: request.source, webhookEventId: webhook.id };
  if (request.kind === "RESUME") {
    await database.auditLog.create({ data: { organizationId, type: "consent.resume-requested", payload: details } });
    return;
  }
  await database.$transaction(async (transaction) => {
    // Recorded at processing time: a delayed opt-out must still win over older consent.
    const recorded = await transaction.consent.createMany({
      data: [{ contactId, organizationId, senderId, status: "OPTED_OUT", source: request.source, scope: "all", providerEventId: request.providerEventId }],
      skipDuplicates: true,
    });
    if (recorded.count === 0) return;
    await transaction.auditLog.create({ data: { organizationId, type: "consent.recorded", payload: { ...details, status: "OPTED_OUT" } } });
  });
}
