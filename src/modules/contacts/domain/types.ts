export type ConsentDecision =
  | { eligible: true }
  | { eligible: false; reason: "SUPPRESSED" | "NO_CONSENT" };

export type ConsentCheckInput = {
  organizationId: string;
  senderId: string;
  recipientId: string;
};

export interface ConsentPolicy {
  check(input: ConsentCheckInput): Promise<ConsentDecision>;
}
