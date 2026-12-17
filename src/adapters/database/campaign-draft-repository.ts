import type { CampaignAudienceInput, CampaignDraftRepository } from "../../modules/campaigns/application/campaign-authoring.js";
import { latestConsentByContact } from "./consent-policy.js";
import type { DatabaseClient } from "./prisma-client.js";
import type { Prisma } from "@prisma/client";
import type { SegmentFieldRule } from "../../modules/contacts/domain/segment.js";
import { listColumns, personalize, type CampaignMessage } from "../../modules/campaigns/domain/personalization.js";
import type { CampaignAudience } from "../../modules/campaigns/domain/types.js";

export class PrismaCampaignDraftRepository implements CampaignDraftRepository {
  constructor(private readonly database: DatabaseClient) {}

  async createDraft(input: Parameters<CampaignDraftRepository["createDraft"]>[0]) {
    return this.database.$transaction(async (transaction) => {
      const contacts = await contactsForAudience(transaction, input, listColumns(input.message));

      const campaign = await transaction.campaign.create({
        data: {
          organizationId: input.organizationId,
          name: input.name,
          senderId: input.senderId,
          message: input.message as Prisma.InputJsonObject,
          audience: audienceOf(input) as Prisma.InputJsonObject,
          approvalThreshold: input.approvalThreshold,
          recipients: {
            create: recipientsFor(input.message, contacts),
          },
        },
        select: { id: true, organizationId: true, name: true, senderId: true, state: true, approvalThreshold: true },
      });
      if (campaign.state !== "DRAFT") throw new Error("New campaign must start in DRAFT state.");
      return { ...campaign, state: "DRAFT" as const, recipientCount: contacts.length };
    });
  }

  async listAudience(input: CampaignAudienceInput & { organizationId: string; senderId: string; columns: readonly string[] }) {
    const contacts = await this.database.$transaction((transaction) => contactsForAudience(transaction, input, input.columns));
    const consents = await latestConsentByContact(this.database, { organizationId: input.organizationId, senderId: input.senderId, contactIds: contacts.map(({ id }) => id) });
    return contacts.map(({ id, name, values }) => ({ name, ...(values ? { values } : {}), eligible: consents.get(id) === "OPTED_IN" }));
  }

  async updateDraft(campaignId: string, input: Parameters<CampaignDraftRepository["createDraft"]>[0]) {
    return this.database.$transaction(async (transaction) => {
      const existing = await transaction.campaign.findFirst({ where: { id: campaignId, organizationId: input.organizationId }, select: { id: true, state: true } });
      if (!existing) throw new Error("Campaign was not found in the authorized organization.");
      if (existing.state !== "DRAFT") throw new Error("Only DRAFT campaigns can be edited.");
      const contacts = await contactsForAudience(transaction, input, listColumns(input.message));
      const campaign = await transaction.campaign.update({
        where: { id: campaignId },
        data: {
          name: input.name,
          senderId: input.senderId,
          message: input.message as Prisma.InputJsonObject,
          audience: audienceOf(input) as Prisma.InputJsonObject,
          approvalThreshold: input.approvalThreshold,
          approved: false,
          recipients: { deleteMany: {}, create: recipientsFor(input.message, contacts) },
        },
        select: { id: true, organizationId: true, name: true, senderId: true, state: true, approvalThreshold: true },
      });
      if (campaign.state !== "DRAFT") throw new Error("Only DRAFT campaigns can be edited.");
      return { ...campaign, state: "DRAFT" as const, recipientCount: contacts.length };
    });
  }
}

type AudienceContact = { id: string; phoneE164: string; name: string | null; values?: Readonly<Record<string, string>> };

/** Freezes each contact's template values so later contact edits and retries cannot change them. */
function recipientsFor(message: CampaignMessage, contacts: readonly AudienceContact[]) {
  const personalized = contacts.map((contact) => ({ contact, ...personalize(message, contact) }));
  const incomplete = personalized.filter(({ missing }) => missing.length > 0);
  if (incomplete.length > 0) {
    throw new Error(`${incomplete.length} of ${contacts.length} contacts have no value for template variable ${[...new Set(incomplete.flatMap(({ missing }) => missing))].join(", ")}; add a fallback.`);
  }
  return personalized.map(({ contact, variables }) => ({
    recipientId: contact.id,
    phoneE164: contact.phoneE164,
    ...(Object.keys(variables).length > 0 ? { variables } : {}),
  }));
}

/** Mirrors the precedence contactsForAudience uses to pick the audience source. */
function audienceOf(input: Parameters<CampaignDraftRepository["createDraft"]>[0]): CampaignAudience {
  if (input.tagIds && input.tagIds.length > 0) return { source: "tags", ids: [...input.tagIds] };
  if (input.groupIds && input.groupIds.length > 0) return { source: "groups", ids: [...input.groupIds] };
  if (input.segmentIds && input.segmentIds.length > 0) return { source: "segments", ids: [...input.segmentIds] };
  if (input.listIds && input.listIds.length > 0) return { source: "lists", ids: [...input.listIds] };
  return { source: "contacts", ids: [...(input.contactIds ?? [])] };
}

async function contactsForAudience(
  transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0],
  input: CampaignAudienceInput & { organizationId: string },
  columns: readonly string[],
): Promise<readonly AudienceContact[]> {
  const contacts: readonly AudienceContact[] = input.listIds && input.listIds.length > 0
    ? await contactsForList(transaction, input.organizationId, input.listIds[0]!, columns)
    : input.tagIds && input.tagIds.length > 0
    ? await contactsForTags(transaction, input.organizationId, input.tagIds)
    : input.groupIds && input.groupIds.length > 0
      ? await contactsForGroups(transaction, input.organizationId, input.groupIds)
      : input.segmentIds && input.segmentIds.length > 0
        ? await contactsForSegments(transaction, input.organizationId, input.segmentIds)
        : await contactsForIds(transaction, input.organizationId, input.contactIds ?? []);
  if (contacts.length === 0 || contacts.length > 10_000) throw new Error("Campaign audience must resolve between 1 and 10,000 contacts.");
  return contacts;
}

/** The list's own name wins over the contact's, which another upload may have set. */
async function contactsForList(
  transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0],
  organizationId: string,
  listId: string,
  columns: readonly string[],
): Promise<readonly AudienceContact[]> {
  const list = await transaction.participantList.findFirst({
    where: { id: listId, organizationId },
    select: {
      columns: true,
      entries: {
        where: { contact: { organizationId, deletedAt: null } },
        select: { name: true, values: true, contact: { select: { id: true, phoneE164: true, name: true } } },
      },
    },
  });
  if (!list) throw new Error("Participant list was not found in the authorized organization.");
  const unknown = columns.filter((column) => !list.columns.includes(column));
  if (unknown.length > 0) throw new Error(`The participant list has no column ${unknown.join(", ")}.`);
  return list.entries.map(({ name, values, contact }) => ({ ...contact, name: name ?? contact.name, values: values as Record<string, string> }));
}

async function contactsForSegments(
  transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0],
  organizationId: string,
  segmentIds: readonly string[],
) {
  const segments = await transaction.contactSegment.findMany({
    where: { organizationId, id: { in: [...segmentIds] } },
    select: { id: true, match: true, tags: { select: { tagId: true } }, groups: { select: { groupId: true } }, fields: { select: { field: true, operator: true, value: true } } },
  });
  if (segments.length !== segmentIds.length) throw new Error("One or more segments were not found in the authorized organization.");
  const rules = segments.map((segment) => {
    const conditions = [
      ...segment.tags.map(({ tagId }) => ({ tags: { some: { tagId } } })),
      ...segment.groups.map(({ groupId }) => ({ groups: { some: { groupId } } })),
      ...segment.fields.map(contactFieldCondition),
    ];
    if (conditions.length === 0) throw new Error("Saved segment must contain at least one rule.");
    return segment.match === "ALL" ? { AND: conditions } : { OR: conditions };
  });
  return transaction.contact.findMany({
    where: { organizationId, deletedAt: null, OR: rules },
    select: { id: true, phoneE164: true, name: true },
  });
}

const FIELD_OPERATOR_FILTERS = { EQUALS: "equals", STARTS_WITH: "startsWith", CONTAINS: "contains" } as const;

function contactFieldCondition(rule: SegmentFieldRule): Prisma.ContactWhereInput {
  const filter = FIELD_OPERATOR_FILTERS[rule.operator];
  return rule.field === "name"
    ? { name: { [filter]: rule.value, mode: "insensitive" } }
    : { phoneE164: { [filter]: rule.value } };
}

async function contactsForGroups(transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0], organizationId: string, groupIds: readonly string[]) {
  const groups = await transaction.contactGroup.findMany({ where: { organizationId, id: { in: [...groupIds] } }, select: { id: true } });
  if (groups.length !== groupIds.length) throw new Error("One or more groups were not found in the authorized organization.");
  return transaction.contact.findMany({ where: { organizationId, deletedAt: null, groups: { some: { groupId: { in: [...groupIds] } } } }, select: { id: true, phoneE164: true, name: true } });
}

async function contactsForIds(
  transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0],
  organizationId: string,
  contactIds: readonly string[],
) {
  const contacts = await transaction.contact.findMany({
    where: { organizationId, deletedAt: null, id: { in: [...contactIds] } },
    select: { id: true, phoneE164: true, name: true },
  });
  if (contacts.length !== contactIds.length) throw new Error("One or more contacts were not found in the authorized organization.");
  return contacts;
}

async function contactsForTags(
  transaction: Parameters<Parameters<DatabaseClient["$transaction"]>[0]>[0],
  organizationId: string,
  tagIds: readonly string[],
) {
  const tags = await transaction.tag.findMany({
    where: { organizationId, id: { in: [...tagIds] } },
    select: { id: true },
  });
  if (tags.length !== tagIds.length) throw new Error("One or more tags were not found in the authorized organization.");
  return transaction.contact.findMany({
    where: { organizationId, deletedAt: null, tags: { some: { tagId: { in: [...tagIds] } } } },
    select: { id: true, phoneE164: true, name: true },
  });
}
