import type { Prisma } from "@prisma/client";
import type { ConsentStatus, NewParticipantList, ParticipantListRepository, ParticipantListSummary } from "../../modules/contacts/application/participant-list-service.js";
import { latestConsentByContact } from "./consent-policy.js";
import type { DatabaseClient } from "./prisma-client.js";

const LIST_LIMIT = 100;
/** A full list writes up to 10,000 contacts, consents and entries. */
const CREATE_TIMEOUT_MS = 60_000;

export class PrismaParticipantListRepository implements ParticipantListRepository {
  constructor(private readonly database: DatabaseClient) {}

  async consentByPhone(organizationId: string, senderId: string, phones: readonly string[]): Promise<ReadonlyMap<string, ConsentStatus>> {
    const contacts = await this.database.contact.findMany({
      where: { organizationId, phoneE164: { in: [...phones] } },
      select: { id: true, phoneE164: true },
    });
    const latest = await latestConsentByContact(this.database, { organizationId, senderId, contactIds: contacts.map(({ id }) => id) });
    return new Map(contacts.flatMap(({ id, phoneE164 }) => {
      const status = latest.get(id);
      return status ? [[phoneE164, status] as const] : [];
    }));
  }

  async create(input: NewParticipantList): Promise<{ id: string; consentsRecorded: number }> {
    const { organizationId, participants } = input;
    const phones = participants.map(({ phoneE164 }) => phoneE164);
    return this.database.$transaction(async (transaction) => {
      await transaction.contact.createMany({
        data: participants.map(({ phoneE164, name }) => ({ organizationId, phoneE164, ...(name ? { name } : {}) })),
        skipDuplicates: true,
      });
      // As with a contact import, an explicit upload restores a deleted contact.
      await transaction.contact.updateMany({
        where: { organizationId, phoneE164: { in: phones }, deletedAt: { not: null } },
        data: { deletedAt: null },
      });
      const contacts = await transaction.contact.findMany({ where: { organizationId, phoneE164: { in: phones } }, select: { id: true, phoneE164: true } });
      const contactIds = new Map(contacts.map(({ id, phoneE164 }) => [phoneE164, id]));
      const contactIdOf = (phoneE164: string): string => {
        const id = contactIds.get(phoneE164);
        if (!id) throw new Error("A participant's contact could not be created.");
        return id;
      };

      const list = await transaction.participantList.create({
        data: {
          organizationId,
          name: input.name,
          columns: [...input.columns],
          entries: {
            createMany: {
              data: participants.map((participant) => ({
                contactId: contactIdOf(participant.phoneE164),
                ...(participant.name ? { name: participant.name } : {}),
                values: participant.values as Prisma.InputJsonObject,
              })),
            },
          },
        },
        select: { id: true },
      });
      const { consent } = input;
      if (!consent) return { id: list.id, consentsRecorded: 0 };

      const agreed = participants.filter(({ statesConsent }) => statesConsent).map(({ phoneE164 }) => contactIdOf(phoneE164));
      const known = await latestConsentByContact(transaction, { organizationId, senderId: consent.senderId, contactIds: agreed });
      const recorded = await transaction.consent.createMany({
        data: agreed.filter((contactId) => !known.has(contactId)).map((contactId) => ({ ...consent, contactId, organizationId, status: "OPTED_IN" as const })),
      });
      return { id: list.id, consentsRecorded: recorded.count };
    }, { timeout: CREATE_TIMEOUT_MS });
  }

  async list(organizationId: string): Promise<readonly ParticipantListSummary[]> {
    const lists = await this.database.participantList.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
      take: LIST_LIMIT,
      select: { id: true, name: true, columns: true, createdAt: true, _count: { select: { entries: true } } },
    });
    return lists.map(({ _count, ...list }) => ({ ...list, participantCount: _count.entries }));
  }

  async remove(organizationId: string, listId: string): Promise<boolean> {
    const result = await this.database.participantList.deleteMany({ where: { id: listId, organizationId } });
    return result.count === 1;
  }
}
