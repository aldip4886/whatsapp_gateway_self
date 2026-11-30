import type {
  NormalizedStatusEvent,
  ProviderOutboundMessage,
  ProviderSendResult,
  WhatsAppProvider,
} from "../../modules/whatsapp/domain/provider.js";
import type { DispatchFailureClass } from "../../modules/messaging/application/error-classification.js";

type HttpTransport = (url: string, init: RequestInit) => Promise<Response>;

export class MetaCloudApiError extends Error {
  readonly failureClass: DispatchFailureClass;

  constructor(readonly status: number, message: string, readonly retryAfterMs?: number) {
    super(message);
    this.name = "MetaCloudApiError";
    this.failureClass = status === 429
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
          ...this.toProviderPayload(message.message),
        }),
      },
    );

    if (!response.ok) {
      throw new MetaCloudApiError(response.status, `Meta send failed with status ${response.status}.`);
    }
    const payload = (await response.json()) as { messages?: Array<{ id?: string }> };
    const providerMessageId = payload.messages?.[0]?.id;
    if (!providerMessageId) throw new MetaCloudApiError(response.status, "Meta response did not include a message ID.");
    return { providerMessageId };
  }

  normalizeStatus(payload: unknown): readonly NormalizedStatusEvent[] {
    const statuses = (payload as { entry?: Array<{ changes?: Array<{ value?: { statuses?: Array<Record<string, unknown>> } }> }> }).entry
      ?.flatMap((entry) => entry.changes ?? [])
      .flatMap((change) => change.value?.statuses ?? []) ?? [];
    return statuses.flatMap((status) => {
      const providerMessageId = typeof status.id === "string" ? status.id : undefined;
      const rawStatus = status.status;
      if (!providerMessageId || (rawStatus !== "sent" && rawStatus !== "delivered" && rawStatus !== "read" && rawStatus !== "failed")) return [];
      return [{
        providerMessageId,
        status: rawStatus.toUpperCase() as NormalizedStatusEvent["status"],
        occurredAt: new Date(typeof status.timestamp === "string" ? Number(status.timestamp) * 1000 : Date.now()),
        ...(typeof status.errors === "string" ? { errorReason: status.errors } : {}),
      }];
    });
  }

  private toProviderPayload(message: ProviderOutboundMessage["message"]): Record<string, unknown> {
    if (message.kind === "text") return { type: "text", text: { body: message.body } };
    return {
      type: "template",
      template: {
        name: message.templateId,
        language: { code: "en_US" },
        components: [{ type: "body", parameters: Object.values(message.variables).map((text) => ({ type: "text", text })) }],
      },
    };
  }
}
