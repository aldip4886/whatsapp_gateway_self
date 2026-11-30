export type NormalizedWebhookEvent = {
  provider: "whatsapp";
  providerEventId: string;
  payload: unknown;
};

export type WebhookAcceptance = { accepted: boolean; eventId: string };

export interface WebhookEventStore {
  insertIfNew(event: NormalizedWebhookEvent): Promise<{ inserted: boolean; eventId: string }>;
}

export interface WebhookQueue {
  enqueue(eventId: string): Promise<void>;
}
