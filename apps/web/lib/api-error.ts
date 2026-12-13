/** Reads `{ error }` from a failed API response, or falls back to a readable message. */
export async function apiErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "error" in body && typeof body.error === "string") return body.error;
  } catch {
    // Non-JSON error bodies (for example a proxy error page) use the fallback.
  }
  return fallback;
}
