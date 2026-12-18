import { Queue, type ConnectionOptions } from "bullmq";
import type { ReplyQueue } from "../../modules/conversations/domain/reply.js";
import type { QueueInspector, QueueSummary } from "../../platform/queue-operations.js";

export const CONVERSATION_REPLY_QUEUE = "conversation-replies";

const FINISHED_STATES: ReadonlySet<string> = new Set(["failed", "completed"]);
const KEPT_JOBS = 1_000;

export type ReplyJob = { replyId: string };

/** Jobs carry only the reply's ID, so no message text is kept in Redis. */
export class BullMqReplyQueue implements ReplyQueue, QueueInspector {
  private readonly queue: Queue<ReplyJob>;

  constructor(connection: ConnectionOptions, queue?: Queue<ReplyJob>) {
    this.queue = queue ?? new Queue(CONVERSATION_REPLY_QUEUE, { connection });
  }

  async enqueue(replyId: string): Promise<void> {
    const existing = await this.queue.getJob(replyId);
    if (existing) {
      if (!FINISHED_STATES.has(await existing.getState())) return;
      // The database decides whether the reply is still to be sent.
      await existing.remove();
    }
    await this.queue.add("send-reply", { replyId }, {
      jobId: replyId,
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { count: KEPT_JOBS },
      removeOnFail: { count: KEPT_JOBS },
    });
  }

  async close(): Promise<void> {
    await this.queue.close();
  }

  async inspect(): Promise<QueueSummary> {
    const [counts, failedJobs] = await Promise.all([
      this.queue.getJobCounts("waiting", "active", "delayed", "failed", "completed"),
      this.queue.getFailed(0, 9),
    ]);
    const { waiting = 0, active = 0, delayed = 0, failed = 0, completed = 0 } = counts;
    return {
      name: CONVERSATION_REPLY_QUEUE,
      counts: { waiting, active, delayed, failed, completed },
      recentFailures: failedJobs.map(({ id, attemptsMade, failedReason }) => ({ jobId: id ?? "unknown", attemptsMade, reason: failedReason.slice(0, 300) })),
    };
  }
}
