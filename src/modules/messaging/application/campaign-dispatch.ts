import type {
  AuditEvent,
  DispatchCommand,
  DispatchJob,
  DispatchResult,
} from "../domain/types.js";
import { messageForRecipient } from "../domain/recipient-message.js";

export interface CampaignEligibility {
  isSuppressed(input: { organizationId: string; senderId: string; recipientId: string }): Promise<boolean>;
}

export interface DispatchQueue {
  /**
   * Must be idempotent by `job.idempotencyKey`. A retry of the same dispatch
   * command may call enqueue again after a partial failure.
   */
  enqueue(job: DispatchJob): Promise<void>;
  /** True when an earlier, interrupted dispatch already queued this recipient. */
  isQueued?(idempotencyKey: string): Promise<boolean>;
}

export interface AuditLog {
  record(event: AuditEvent): Promise<void>;
}

export type CampaignDispatchDependencies = {
  eligibility: CampaignEligibility;
  queue: DispatchQueue;
  audit: AuditLog;
};

export class CampaignDispatchError extends Error {
  constructor(
    readonly code:
      | "CAMPAIGN_APPROVAL_REQUIRED"
      | "DUPLICATE_RECIPIENT_SNAPSHOT",
    message: string,
  ) {
    super(message);
    this.name = "CampaignDispatchError";
  }
}

/**
 * Deep module for turning a validated campaign command into safe recipient jobs.
 * Suppression is intentionally rechecked here, at the last application seam
 * before an external send can occur.
 */
export class CampaignDispatch {
  constructor(private readonly dependencies: CampaignDispatchDependencies) {}

  async dispatch(command: DispatchCommand): Promise<DispatchResult> {
    if (
      command.recipients.length > command.approvalThreshold &&
      !command.approved
    ) {
      throw new CampaignDispatchError(
        "CAMPAIGN_APPROVAL_REQUIRED",
        "Campaign approval is required above the configured recipient threshold.",
      );
    }

    const snapshotIds = new Set<string>();
    for (const recipient of command.recipients) {
      if (snapshotIds.has(recipient.recipientSnapshotId)) {
        throw new CampaignDispatchError(
          "DUPLICATE_RECIPIENT_SNAPSHOT",
          `Recipient snapshot ${recipient.recipientSnapshotId} appears more than once.`,
        );
      }
      snapshotIds.add(recipient.recipientSnapshotId);
    }

    let queued = 0;
    let suppressed = 0;

    for (const recipient of command.recipients) {
      const idempotencyKey = `${command.campaignId}:${recipient.recipientSnapshotId}`;
      if (await this.dependencies.eligibility.isSuppressed({
        organizationId: command.organizationId,
        senderId: command.senderId,
        recipientId: recipient.recipientId,
      })) {
        // An existing job settles as a consent failure, so the total must include it.
        if (await this.dependencies.queue.isQueued?.(idempotencyKey)) queued += 1;
        else suppressed += 1;
        continue;
      }

      await this.dependencies.queue.enqueue({
        campaignId: command.campaignId,
        organizationId: command.organizationId,
        senderId: command.senderId,
        recipientSnapshotId: recipient.recipientSnapshotId,
        recipientId: recipient.recipientId,
        phoneE164: recipient.phoneE164,
        message: messageForRecipient(command.message, recipient.variables),
        idempotencyKey,
      });
      queued += 1;
    }

    const result: DispatchResult = {
      campaignId: command.campaignId,
      queued,
      suppressed,
    };

    await this.dependencies.audit.record({
      type: "campaign.dispatch.queued",
      organizationId: command.organizationId,
      campaignId: result.campaignId,
      queued: result.queued,
      suppressed: result.suppressed,
    });

    return result;
  }
}
