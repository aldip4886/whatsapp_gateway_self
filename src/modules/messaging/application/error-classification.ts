export type DispatchFailureClass =
  | "TRANSIENT"
  | "PERMANENT"
  | "POLICY_CONSENT"
  | "VALIDATION"
  | "PROVIDER_LIMIT";

export type ClassifiedDispatchError = Error & {
  failureClass?: DispatchFailureClass;
  retryAfterMs?: number;
};

export function classifyProviderError(error: unknown): DispatchFailureClass {
  const candidate = error as Partial<ClassifiedDispatchError> | null;
  if (candidate?.failureClass) return candidate.failureClass;

  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  if (message.includes("rate limit") || message.includes("too many requests")) return "PROVIDER_LIMIT";
  if (message.includes("timeout") || message.includes("temporar") || message.includes("network")) return "TRANSIENT";
  if (message.includes("consent") || message.includes("suppressed") || message.includes("policy")) return "POLICY_CONSENT";
  if (message.includes("invalid") || message.includes("malformed")) return "VALIDATION";
  return "PERMANENT";
}
