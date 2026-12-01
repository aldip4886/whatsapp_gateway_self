import { requirePermission, type AuthorizationContext } from "./auth/rbac.js";

export type QueueSummary = {
  name: string;
  counts: { waiting: number; active: number; delayed: number; failed: number; completed: number };
  recentFailures: readonly { jobId: string; attemptsMade: number; reason: string }[];
};

export interface QueueInspector {
  inspect(): Promise<QueueSummary>;
}

export class QueueOperations {
  constructor(private readonly queues: readonly QueueInspector[]) {}

  async snapshot(context: AuthorizationContext): Promise<readonly QueueSummary[]> {
    requirePermission(context, "operations:read");
    return Promise.all(this.queues.map((queue) => queue.inspect()));
  }
}
