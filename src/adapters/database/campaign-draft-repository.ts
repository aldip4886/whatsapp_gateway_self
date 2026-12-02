import type { CampaignDraftRepository } from "../../modules/campaigns/application/campaign-authoring.js";
import type { DatabaseClient } from "./prisma-client.js";
import type { Prisma } from "@prisma/client";

export class PrismaCampaignDraftRepository implements CampaignDraftRepository {
  constructor(private readonly database: DatabaseClient) {}

  async createDraft(input: Parameters<CampaignDraftRepository["createDraft"]>[0]) {
    return this.database.$transaction(async (transaction) => {
      const contacts = await transaction.contact.findMany({
        where: { organizationId: input.organizationId, id: { in: [...input.contactIds] } },
        select: { id: true, phoneE164: true },
      });
      if (contacts.length !== input.contactIds.length) {
        throw new Error("One or more contacts were not found in the authorized organization.");
      }

      const campaign = await transaction.campaign.create({
        data: {
          organizationId: input.organizationId,
          name: input.name,
          senderId: input.senderId,
          message: input.message as Prisma.InputJsonObject,
          approvalThreshold: input.approvalThreshold,
          recipients: {
            create: contacts.map((contact) => ({ recipientId: contact.id, phoneE164: contact.phoneE164 })),
          },
        },
        select: { id: true, organizationId: true, name: true, senderId: true, state: true, approvalThreshold: true },
      });
      if (campaign.state !== "DRAFT") throw new Error("New campaign must start in DRAFT state.");
      return { ...campaign, state: "DRAFT" as const, recipientCount: contacts.length };
    });
  }
}
