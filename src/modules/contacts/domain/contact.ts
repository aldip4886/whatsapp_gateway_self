export type Contact = {
  id: string;
  organizationId: string;
  phoneE164: string;
  name?: string;
  createdAt: Date;
  updatedAt: Date;
};

export type ContactInput = {
  organizationId: string;
  phone: string;
  name?: string;
};

export type ContactListQuery = {
  organizationId: string;
  query?: string;
  page: number;
  limit: number;
};

export type ContactListResult = {
  contacts: ReadonlyArray<Contact>;
  total: number;
};

export interface ContactRepository {
  create(input: ContactInput & { phoneE164: string }): Promise<Contact>;
  findByPhone(organizationId: string, phoneE164: string): Promise<Contact | null>;
  list(query: ContactListQuery): Promise<ContactListResult>;
  remove(organizationId: string, contactId: string): Promise<void>;
}

export class ContactValidationError extends Error {
  constructor(readonly code: "INVALID_PHONE" | "EMPTY_NAME", message: string) {
    super(message);
    this.name = "ContactValidationError";
  }
}

export function normalizePhoneE164(phone: string): string {
  const normalized = phone.trim().replace(/[\s().-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new ContactValidationError("INVALID_PHONE", "Phone must be a valid E.164 number.");
  }
  return normalized;
}

export function validateContactInput(input: ContactInput): ContactInput & { phoneE164: string } {
  const phoneE164 = normalizePhoneE164(input.phone);
  if (input.name !== undefined && input.name.trim() === "") {
    throw new ContactValidationError("EMPTY_NAME", "Contact name cannot be empty.");
  }
  return { ...input, phoneE164 };
}
