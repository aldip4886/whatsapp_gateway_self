import { apiErrorMessage } from "./api-error.js";

/** Sends a same-origin JSON request and returns the parsed body, or throws the API error. */
export async function requestJson<T>(url: string, init: RequestInit, fallbackError: string, fetcher: typeof fetch = fetch): Promise<T> {
  const response = await fetcher(url, {
    ...init,
    credentials: "include",
    ...(init.body === undefined ? {} : { headers: { "content-type": "application/json" } }),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, fallbackError));
  return (await response.json()) as T;
}
