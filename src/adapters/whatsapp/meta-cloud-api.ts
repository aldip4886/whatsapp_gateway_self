import {
  ACCOUNT_EVENT_FIELDS,
  type AccountEventField,
  type InboundContent,
  type InboundMessageKind,
  type NormalizedAccountEvent,
  type NormalizedInboundMessage,
  type NormalizedMarketingPreference,
  type NormalizedStatusEvent,
  type NormalizedReplyEvent,
  type ProviderOutboundMessage,
  type ProviderSendResult,
  type WhatsAppProvider,
} from "../../modules/whatsapp/domain/provider.js";
import type { DispatchFailureClass } from "../../modules/messaging/application/error-classification.js";
import { orderParameterNames, variableSlot, type HeaderMediaType } from "../../modules/templates/domain/template-variables.js";

const SEND_TIMEOUT_MS = 30_000;

type HttpTransport = (url: string, init: RequestInit) => Promise<Response>;

function retryAfterMilliseconds(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1_000);
  const retryAt = Date.parse(value);
  return Number.isFinite(retryAt) ? Math.max(0, retryAt - Date.now()) : undefined;
}

/** The `value` of every change that names the receiving phone number, with that number's ID. */
function phoneNumberChanges(payload: unknown): ReadonlyArray<{ providerPhoneNumberId: string; value: Record<string, unknown> }> {
  const entries = asRecord(payload)?.entry;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    const changes = asRecord(entry)?.changes;
    if (!Array.isArray(changes)) return [];
    return changes.flatMap((change) => {
      const value = asRecord(asRecord(change)?.value);
      const providerPhoneNumberId = asRecord(value?.metadata)?.phone_number_id;
      return value && typeof providerPhoneNumberId === "string" ? [{ providerPhoneNumberId, value }] : [];
    });
  });
}

function phoneFromWaId(waId: unknown): { phoneE164?: string } {
  return typeof waId === "string" && /^[1-9]\d{7,14}$/.test(waId) ? { phoneE164: `+${waId}` } : {};
}

/** Falls back to now: a missing timestamp must not lose the message. */
function dateFromUnixSeconds(seconds: unknown): Date {
  const date = new Date(typeof seconds === "string" || typeof seconds === "number" ? Number(seconds) * 1_000 : Number.NaN);
  return Number.isFinite(date.getTime()) ? date : new Date();
}

function messageText(message: Record<string, unknown>): string | undefined {
  const interactive = asRecord(message.interactive);
  const text = asRecord(message.text)?.body
    ?? asRecord(message.button)?.text
    ?? asRecord(interactive?.button_reply)?.title
    ?? asRecord(interactive?.list_reply)?.title;
  return typeof text === "string" ? text : undefined;
}

const MEDIA_KINDS: ReadonlyMap<string, InboundMessageKind> = new Map([
  ["image", "IMAGE"],
  ["video", "VIDEO"],
  ["audio", "AUDIO"],
  ["document", "DOCUMENT"],
  ["sticker", "STICKER"],
]);

/** Anything that is not text or complete media becomes an UNSUPPORTED placeholder. */
function messageContent(message: Record<string, unknown>, text: string | undefined): InboundContent {
  const providerType = typeof message.type === "string" ? message.type : "unknown";
  if (text !== undefined) return { kind: "TEXT", providerType };
  const kind = MEDIA_KINDS.get(providerType);
  const media = asRecord(message[providerType]);
  if (!kind || !media || typeof media.id !== "string") return { kind: "UNSUPPORTED", providerType };
  return {
    kind,
    providerType,
    media: {
      providerMediaId: media.id,
      ...(typeof media.mime_type === "string" ? { mimeType: media.mime_type } : {}),
      ...(typeof media.filename === "string" ? { fileName: media.filename } : {}),
      ...(typeof media.caption === "string" ? { caption: media.caption } : {}),
    },
  };
}

function userId(value: unknown): { providerUserId?: string } {
  return typeof value === "string" && value ? { providerUserId: value } : {};
}

/** User ID and profile name of a message's sender, from the webhook's contact with the same number or ID. */
function senderIdentity(message: Record<string, unknown>, contacts: unknown): { providerUserId?: string; profileName?: string } {
  const contact = (Array.isArray(contacts) ? contacts : []).map(asRecord).find((item) => item !== undefined && (
    (typeof message.from === "string" && item.wa_id === message.from)
    || (typeof message.from_user_id === "string" && item.user_id === message.from_user_id)
  ));
  const profileName = asRecord(contact?.profile)?.name;
  return {
    ...userId(message.from_user_id ?? contact?.user_id),
    ...(typeof profileName === "string" && profileName ? { profileName } : {}),
  };
}

function isAccountEventField(value: unknown): value is AccountEventField {
  return typeof value === "string" && (ACCOUNT_EVENT_FIELDS as readonly string[]).includes(value);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function textParameters(values: ReadonlyMap<string, string>, named: boolean): Record<string, unknown>[] {
  return orderParameterNames([...values.keys()]).map((name) => ({
    type: "text",
    ...(named ? { parameter_name: name } : {}),
    text: values.get(name)!,
  }));
}

/** Builds Meta template components from component-scoped catalog variable keys. */
function templateComponents(variables: Readonly<Record<string, string>>, named: boolean): Record<string, unknown>[] {
  const header = new Map<string, string>();
  const body = new Map<string, string>();
  const buttons = new Map<number, string>();
  let headerMedia: { mediaType: HeaderMediaType; link: string } | undefined;
  for (const [key, value] of Object.entries(variables)) {
    const slot = variableSlot(key);
    if (slot.component === "header") header.set(slot.name, value);
    else if (slot.component === "header-media") headerMedia = { mediaType: slot.mediaType, link: value };
    else if (slot.component === "button") buttons.set(slot.index, value);
    else body.set(slot.name, value);
  }
  const components: Record<string, unknown>[] = [];
  if (headerMedia) {
    components.push({ type: "header", parameters: [{ type: headerMedia.mediaType, [headerMedia.mediaType]: { link: headerMedia.link } }] });
  } else if (header.size > 0) {
    components.push({ type: "header", parameters: textParameters(header, named) });
  }
  if (body.size > 0) components.push({ type: "body", parameters: textParameters(body, named) });
  for (const index of [...buttons.keys()].sort((left, right) => left - right)) {
    components.push({ type: "button", sub_type: "url", index: String(index), parameters: [{ type: "text", text: buttons.get(index)! }] });
  }
  return components;
}

/** Codes that mean "too many messages, nothing was accepted", whatever the HTTP status. */
const RATE_LIMIT_CODES: ReadonlySet<number> = new Set([4, 80007, 130429, 131056]);

/** Meta's error code only: the error text can quote the request. */
async function providerErrorCode(response: Response): Promise<number | undefined> {
  const body: unknown = await response.json().catch(() => undefined);
  const code = asRecord(asRecord(body)?.error)?.code;
  return typeof code === "number" ? code : undefined;
}

export class MetaCloudApiError extends Error {
  readonly failureClass: DispatchFailureClass;

  constructor(readonly status: number, message: string, readonly retryAfterMs?: number, readonly providerCode?: number) {
    super(message);
    this.name = "MetaCloudApiError";
    this.failureClass = status === 429 || (providerCode !== undefined && RATE_LIMIT_CODES.has(providerCode))
      ? "PROVIDER_LIMIT"
      : status >= 500
        ? "TRANSIENT"
        : status >= 400
          ? "PERMANENT"
          : "TRANSIENT";
  }
}

export class MetaCloudApi implements WhatsAppProvider {
  constructor(
    private readonly options: {
      accessToken: string;
      apiVersion: string;
      transport?: HttpTransport;
    },
  ) {}

  async send(message: ProviderOutboundMessage): Promise<ProviderSendResult> {
    const transport = this.options.transport ?? fetch;
    const response = await transport(
      `https://graph.facebook.com/${this.options.apiVersion}/${message.senderPhoneId}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.options.accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: message.recipientPhoneE164,
          ...(message.callbackData ? { biz_opaque_callback_data: message.callbackData } : {}),
          ...this.toProviderPayload(message.message),
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      },
    );

    if (!response.ok) {
      const code = await providerErrorCode(response);
      throw new MetaCloudApiError(
        response.status,
        `Meta send failed with status ${response.status}${code === undefined ? "" : ` (code ${code})`}.`,
        response.status === 429 ? retryAfterMilliseconds(response.headers.get("retry-after")) : undefined,
        code,
      );
    }
    const payload = (await response.json()) as { messages?: Array<{ id?: string }> };
    const providerMessageId = payload.messages?.[0]?.id;
    if (!providerMessageId) throw new MetaCloudApiError(response.status, "Meta response did not include a message ID.");
    return { providerMessageId };
  }

  normalizeStatus(payload: unknown): readonly NormalizedStatusEvent[] {
    const root = asRecord(payload);
    if (!root || !Array.isArray(root.entry)) return [];

    const normalized: NormalizedStatusEvent[] = [];
    for (const entryValue of root.entry) {
      const entry = asRecord(entryValue);
      if (!entry || !Array.isArray(entry.changes)) continue;
      for (const changeValue of entry.changes) {
        const change = asRecord(changeValue);
        const value = asRecord(change?.value);
        if (!value || !Array.isArray(value.statuses)) continue;
        for (const statusValue of value.statuses) {
          const status = asRecord(statusValue);
          if (!status) continue;
          const providerMessageId = typeof status?.id === "string" ? status.id : undefined;
          const rawStatus = status?.status;
          if (!providerMessageId || (rawStatus !== "sent" && rawStatus !== "delivered" && rawStatus !== "read" && rawStatus !== "failed")) continue;
          const timestamp = typeof status.timestamp === "string" ? Number(status.timestamp) * 1000 : Date.now();
          const occurredAt = new Date(timestamp);
          if (!Number.isFinite(occurredAt.getTime())) continue;
          const errors = Array.isArray(status.errors) ? status.errors : [];
          const errorReason = errors
            .map((error) => asRecord(error)?.message)
            .find((message): message is string => typeof message === "string");
          const errorCode = errors.map((error) => asRecord(error)?.code).find((code): code is number => typeof code === "number");
          const callbackData = typeof status.biz_opaque_callback_data === "string" ? status.biz_opaque_callback_data : undefined;
          normalized.push({
            providerMessageId,
            status: rawStatus.toUpperCase() as NormalizedStatusEvent["status"],
            occurredAt,
            ...(callbackData ? { callbackData } : {}),
            ...(errorReason ? { errorReason } : {}),
            ...(errorCode === undefined ? {} : { errorCode }),
          });
        }
      }
    }
    return normalized;
  }

  normalizeReplies(payload: unknown): readonly NormalizedReplyEvent[] {
    const root = asRecord(payload);
    if (!root || !Array.isArray(root.entry)) return [];

    const replies: NormalizedReplyEvent[] = [];
    for (const entryValue of root.entry) {
      const entry = asRecord(entryValue);
      if (!entry || !Array.isArray(entry.changes)) continue;
      for (const changeValue of entry.changes) {
        const change = asRecord(changeValue);
        const value = asRecord(change?.value);
        if (!value || !Array.isArray(value.messages)) continue;
        for (const messageValue of value.messages) {
          const message = asRecord(messageValue);
          const context = asRecord(message?.context);
          const providerReplyId = typeof message?.id === "string" ? message.id : undefined;
          const providerMessageId = typeof context?.id === "string" ? context.id : undefined;
          const timestamp = typeof message?.timestamp === "string" ? Number(message.timestamp) * 1_000 : Number.NaN;
          const occurredAt = new Date(timestamp);
          if (!providerReplyId || !providerMessageId || !Number.isFinite(occurredAt.getTime())) continue;
          replies.push({ providerMessageId, providerReplyId, occurredAt });
        }
      }
    }
    return replies;
  }

  normalizeInboundMessages(payload: unknown): readonly NormalizedInboundMessage[] {
    return phoneNumberChanges(payload).flatMap(({ providerPhoneNumberId, value }) => {
      if (!Array.isArray(value.messages)) return [];
      return value.messages.flatMap((item): NormalizedInboundMessage[] => {
        const message = asRecord(item);
        if (!message || typeof message.id !== "string") return [];
        const text = messageText(message);
        const repliedTo = asRecord(message.context)?.id;
        return [{
          providerPhoneNumberId,
          providerMessageId: message.id,
          ...phoneFromWaId(message.from),
          ...senderIdentity(message, value.contacts),
          ...(text === undefined ? {} : { text }),
          content: messageContent(message, text),
          ...(typeof repliedTo === "string" ? { repliedToProviderMessageId: repliedTo } : {}),
          occurredAt: dateFromUnixSeconds(message.timestamp),
        }];
      });
    });
  }

  normalizeMarketingPreferences(payload: unknown): readonly NormalizedMarketingPreference[] {
    return phoneNumberChanges(payload).flatMap(({ providerPhoneNumberId, value }) => {
      if (!Array.isArray(value.user_preferences)) return [];
      return value.user_preferences.flatMap((item): NormalizedMarketingPreference[] => {
        const preference = asRecord(item);
        const choice = preference?.value === "stop" ? "STOP" : preference?.value === "resume" ? "RESUME" : undefined;
        if (!preference || preference.category !== "marketing_messages" || !choice) return [];
        return [{ providerPhoneNumberId, ...phoneFromWaId(preference.wa_id), ...userId(preference.user_id), value: choice, occurredAt: dateFromUnixSeconds(preference.timestamp) }];
      });
    });
  }

  normalizeAccountEvents(payload: unknown): readonly NormalizedAccountEvent[] {
    const root = asRecord(payload);
    if (!root || !Array.isArray(root.entry)) return [];

    const events: NormalizedAccountEvent[] = [];
    for (const entryValue of root.entry) {
      const entry = asRecord(entryValue);
      const providerAccountId = typeof entry?.id === "string" ? entry.id : undefined;
      if (!entry || !providerAccountId || !Array.isArray(entry.changes)) continue;
      const occurredAt = new Date(typeof entry.time === "number" ? entry.time * 1_000 : Date.now());
      if (!Number.isFinite(occurredAt.getTime())) continue;
      for (const changeValue of entry.changes) {
        const change = asRecord(changeValue);
        const field = change?.field;
        const value = asRecord(change?.value);
        if (!value || !isAccountEventField(field)) continue;
        const event = typeof value.event === "string" ? value.event : typeof value.decision === "string" ? value.decision : "UNKNOWN";
        events.push({ providerAccountId, field, event, occurredAt, details: value });
      }
    }
    return events;
  }

  private toProviderPayload(message: ProviderOutboundMessage["message"]): Record<string, unknown> {
    if (message.kind === "text") return { type: "text", text: { body: message.body } };
    if (message.kind === "template") {
      const components = templateComponents(message.variables, message.parameterFormat === "NAMED");
      return {
        type: "template",
        template: {
          name: message.templateId,
          language: { code: message.language },
          ...(components.length > 0 ? { components } : {}),
        },
      };
    }
    return {
      type: message.mediaType,
      [message.mediaType]: {
        link: message.url,
        ...(message.caption ? { caption: message.caption } : {}),
        ...(message.mediaType === "document" && message.fileName ? { filename: message.fileName } : {}),
      },
    };
  }
}
