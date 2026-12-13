/** Registers the organization's WhatsApp number so campaigns and the worker can use it. */
export type ConfirmedPhoneNumber = { id: string; displayPhoneNumber: string; verifiedName: string };

export type SenderRegistrationInput = {
  organizationName: string;
  businessAccountId: string;
  phoneNumberId: string;
};

export type SenderRecord = SenderRegistrationInput & { displayName: string };

export interface SenderRegistry {
  /** Name of the organization that already owns this phone number ID, if any. */
  findSenderOrganization(phoneNumberId: string): Promise<string | null>;
  /** Upserts organization, business account and sender; returns the sender's database ID. */
  save(record: SenderRecord): Promise<{ senderId: string; organizationId: string }>;
  listOtherActiveSenders(organizationId: string, senderId: string): Promise<readonly { id: string; providerPhoneNumberId: string }[]>;
}

export type SenderRegistrationDependencies = {
  lookup(request: { businessAccountId: string; phoneNumberId: string }): Promise<ConfirmedPhoneNumber>;
  registry: SenderRegistry;
};

export type SenderRegistrationResult = {
  senderId: string;
  organizationId: string;
  phone: ConfirmedPhoneNumber;
  otherActiveSenders: readonly { id: string; providerPhoneNumberId: string }[];
};

const META_ID = /^\d{1,32}$/;

function validated(input: SenderRegistrationInput): SenderRegistrationInput {
  const organizationName = input.organizationName.trim();
  const businessAccountId = input.businessAccountId.trim();
  const phoneNumberId = input.phoneNumberId.trim();
  if (!organizationName) throw new Error("Organization name is required.");
  if (!META_ID.test(businessAccountId)) throw new Error("WhatsApp Business Account ID must be numeric.");
  if (!META_ID.test(phoneNumberId)) throw new Error("Phone number ID must be numeric (it is not the phone number itself).");
  return { organizationName, businessAccountId, phoneNumberId };
}

export async function registerSender(input: SenderRegistrationInput, dependencies: SenderRegistrationDependencies): Promise<SenderRegistrationResult> {
  const request = validated(input);
  const phone = await dependencies.lookup({ businessAccountId: request.businessAccountId, phoneNumberId: request.phoneNumberId });

  const owner = await dependencies.registry.findSenderOrganization(request.phoneNumberId);
  if (owner !== null && owner !== request.organizationName) {
    throw new Error(`Phone number ID ${request.phoneNumberId} is already registered to organization "${owner}".`);
  }

  const displayName = phone.verifiedName || phone.displayPhoneNumber || request.phoneNumberId;
  const saved = await dependencies.registry.save({ ...request, displayName });
  const otherActiveSenders = await dependencies.registry.listOtherActiveSenders(saved.organizationId, saved.senderId);
  return { ...saved, phone, otherActiveSenders };
}
