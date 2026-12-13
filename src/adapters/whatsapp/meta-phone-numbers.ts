import { MetaCloudApiError } from "./meta-cloud-api.js";

type HttpTransport = (url: string, init: RequestInit) => Promise<Response>;

const GRAPH_ORIGIN = "https://graph.facebook.com";
const PHONE_FIELDS = "id,display_phone_number,verified_name";

export type BusinessPhoneNumber = { id: string; displayPhoneNumber: string; verifiedName: string };

export type PhoneNumberLookupOptions = {
  accessToken: string;
  apiVersion: string;
  businessAccountId: string;
  phoneNumberId: string;
  transport?: HttpTransport;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function metaErrorMessage(payload: unknown): string {
  const message = asRecord(asRecord(payload)?.error)?.message;
  return typeof message === "string" ? message : "no error details";
}

/**
 * Confirms that the access token can read the business account and that the
 * phone number belongs to it, so a sender is never registered against the
 * wrong account.
 */
export async function findBusinessPhoneNumber(options: PhoneNumberLookupOptions): Promise<BusinessPhoneNumber> {
  const transport = options.transport ?? fetch;
  const url = new URL(`${GRAPH_ORIGIN}/${encodeURIComponent(options.apiVersion)}/${encodeURIComponent(options.businessAccountId)}/phone_numbers`);
  url.searchParams.set("fields", PHONE_FIELDS);
  const response = await transport(url.toString(), { headers: { authorization: `Bearer ${options.accessToken}` } });
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw new MetaCloudApiError(response.status, `Meta rejected the request (${response.status}): ${metaErrorMessage(payload)}`);

  const data = asRecord(payload)?.data;
  if (!Array.isArray(data)) throw new MetaCloudApiError(response.status, "Meta phone number listing response was malformed.");
  const match = data.map(asRecord).find((row) => row?.id === options.phoneNumberId);
  if (!match) {
    throw new Error(`Phone number ID ${options.phoneNumberId} is not registered in WhatsApp Business Account ${options.businessAccountId}.`);
  }
  return {
    id: options.phoneNumberId,
    displayPhoneNumber: typeof match.display_phone_number === "string" ? match.display_phone_number : "",
    verifiedName: typeof match.verified_name === "string" ? match.verified_name : "",
  };
}
