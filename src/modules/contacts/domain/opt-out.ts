const STOP_KEYWORDS: ReadonlySet<string> = new Set(["STOP", "BERHENTI", "UNSUBSCRIBE"]);

/**
 * True when the whole message is a stop keyword, apart from punctuation or emoji around it. Sentences that merely contain
 * one ("jangan stop") are conversation, not a request.
 */
export function isStopRequest(text: string): boolean {
  return STOP_KEYWORDS.has(text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}?]+$/gu, "").toUpperCase());
}
