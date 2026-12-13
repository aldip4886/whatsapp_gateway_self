import { describe, expect, it } from "vitest";
import { BullMqDispatchQueue } from "../../src/adapters/queue/bullmq-dispatch-queue.js";
import { BullMqWebhookQueue } from "../../src/adapters/queue/bullmq-webhook-queue.js";

// BullMQ 6 treats its Redis client as an optional peer dependency. Without it,
// constructing a queue from connection options throws and every dispatch and
// webhook job fails at runtime, while mocked unit tests still pass.
describe("BullMQ Redis client", () => {
  it.each([
    ["dispatch", () => new BullMqDispatchQueue({ host: "127.0.0.1", port: 1, lazyConnect: true, maxRetriesPerRequest: null })],
    ["webhook", () => new BullMqWebhookQueue({ host: "127.0.0.1", port: 1, lazyConnect: true, maxRetriesPerRequest: null })],
  ])("constructs the %s queue from connection options", async (_name, create) => {
    let queue: { close(): Promise<void> } | undefined;
    expect(() => { queue = create(); }).not.toThrow();
    await queue?.close();
  });
});
