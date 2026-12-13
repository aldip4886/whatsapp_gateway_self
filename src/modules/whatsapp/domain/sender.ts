/** A WhatsApp phone number the organization can send from. */
export type SenderSummary = {
  id: string;
  displayName: string | null;
  providerPhoneNumberId: string;
};

export interface SenderRepository {
  listActive(organizationId: string): Promise<readonly SenderSummary[]>;
}
