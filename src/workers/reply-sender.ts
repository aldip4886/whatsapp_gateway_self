import { MetaCloudApiError } from "../adapters/whatsapp/meta-cloud-api.js";
import type { ReplyPolicy } from "../modules/conversations/application/reply-policy.js";
import { MAX_REPLY_AGE_MS, type ReplyDeliveryStore, type ReplyQueue } from "../modules/conversations/domain/reply.js";
import { TemplateCatalogError } from "../modules/templates/application/template-catalog.js";
import type { WhatsAppProvider } from "../modules/whatsapp/domain/provider.js";

/** Marks a delivery callback as belonging to a reply instead of a campaign message. */
export const REPLY_CALLBACK_PREFIX = "reply:";

/** Waiting longer than this means the job was lost between the database and the queue. */
const LOST_JOB_MS = 60_000;
/** Longer than a send can take, including the job's own retries. */
const INTERRUPTED_MS = 5 * 60_000;
const RECOVERY_BATCH = 100;

/** Meta accepted nothing; the queue tries again later. */
export class ReplyRateLimitedError extends Error {
  constructor() {
    super("WhatsApp is limiting replies.");
    this.name = "ReplyRateLimitedError";
  }
}

export type ReplySenderDependencies = {
  store: ReplyDeliveryStore;
  policy: Pick<ReplyPolicy, "check">;
  provider: Pick<WhatsAppProvider, "send">;
  now?: () => Date;
};

/** Sends one reply at most once. Errors and logs never contain the message or the recipient. */
export class ReplySender {
  constructor(private readonly dependencies: ReplySenderDependencies) {}

  /** Throws only when the queue should try again. */
  async send(replyId: string, isLastAttempt: boolean): Promise<void> {
    const { store, provider } = this.dependencies;
    if (!(await store.claim(replyId))) return;
    const permit = await this.prepare(replyId);
    if (typeof permit === "string") {
      await store.markFailed(replyId, permit);
      return;
    }
    let providerMessageId: string;
    try {
      ({ providerMessageId } = await provider.send({ ...permit, callbackData: `${REPLY_CALLBACK_PREFIX}${replyId}` }));
    } catch (error) {
      await this.recordFailure(replyId, error, isLastAttempt);
      return;
    }
    await store.markSent(replyId, providerMessageId);
  }

  private async prepare(replyId: string) {
    const { store, policy } = this.dependencies;
    try {
      const reply = await store.load(replyId);
      if (!reply) return "REJECTED";
      const now = this.dependencies.now?.() ?? new Date();
      if (now.getTime() - reply.createdAt.getTime() > MAX_REPLY_AGE_MS) return "EXPIRED";
      const permit = await policy.check(reply.message, reply.target, now);
      if (!permit.allowed) return permit.reason;
      return { senderPhoneId: reply.target.providerPhoneNumberId, recipientPhoneE164: permit.recipient.phoneE164, message: reply.message };
    } catch (error) {
      if (error instanceof TemplateCatalogError) return "TEMPLATE_UNAVAILABLE";
      // Nothing was sent yet, so the job may start over.
      await store.release(replyId);
      throw new Error(`Preparing a reply failed (${error instanceof Error ? error.name : "unknown error"}).`);
    }
  }

  private async recordFailure(replyId: string, error: unknown, isLastAttempt: boolean): Promise<void> {
    const { store } = this.dependencies;
    const refusal = error instanceof MetaCloudApiError ? error : undefined;
    console.error(JSON.stringify({ event: "conversation_reply_failed", replyId, status: refusal?.status, providerCode: refusal?.providerCode, errorType: error instanceof Error ? error.name : "unknown" }));
    if (refusal?.failureClass === "PROVIDER_LIMIT") {
      if (isLastAttempt) return store.markFailed(replyId, "RATE_LIMITED");
      await store.release(replyId);
      throw new ReplyRateLimitedError();
    }
    if (refusal?.failureClass === "PERMANENT") return store.markFailed(replyId, refusal.providerCode === undefined ? "REJECTED" : String(refusal.providerCode));
    // A lost connection or server error: Meta may have accepted the message.
    return store.markUnknown(replyId);
  }
}

/** Finishes replies whose job was lost or whose worker stopped. */
export async function recoverReplies({ store, queue, now = new Date() }: { store: ReplyDeliveryStore; queue: ReplyQueue; now?: Date }): Promise<void> {
  const interrupted = await store.markInterrupted(new Date(now.getTime() - INTERRUPTED_MS));
  const waiting = await store.listWaiting(new Date(now.getTime() - LOST_JOB_MS), RECOVERY_BATCH);
  for (const replyId of waiting) await queue.enqueue(replyId);
  if (interrupted + waiting.length > 0) console.warn(JSON.stringify({ event: "conversation_replies_recovered", interrupted, requeued: waiting.length }));
}
