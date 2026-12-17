import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaCampaignStateStore } from "../../src/adapters/database/campaign-state-store.js";

/** Needs a migrated, disposable database: TEST_DATABASE_URL=postgresql://... npm test */
const url = process.env.TEST_DATABASE_URL;
const now = new Date("2026-12-17T03:00:00.000Z");
const interruptedBefore = new Date("2026-12-17T02:55:00.000Z");
const minutes = (count: number) => new Date(now.getTime() + count * 60_000);

describe.skipIf(!url)("campaign schedule claims on PostgreSQL", () => {
  let first: PrismaClient;
  let second: PrismaClient;
  let organizationId: string;

  beforeAll(() => {
    first = new PrismaClient({ datasourceUrl: url! });
    second = new PrismaClient({ datasourceUrl: url! });
  });
  afterAll(async () => { await Promise.all([first.$disconnect(), second.$disconnect()]); });
  beforeEach(async () => {
    // Other PostgreSQL tests run at the same time and only use completed campaigns.
    await first.campaign.deleteMany({ where: { state: { not: "COMPLETED" } } });
    organizationId = randomUUID();
  });

  const create = (data: { state: "SCHEDULED" | "PAUSED" | "CANCELLED" | "QUEUED" | "DRAFT"; scheduledAt?: Date; updatedAt?: Date }) =>
    first.campaign.create({ data: { organizationId, senderId: randomUUID(), message: { kind: "text", body: "Hello" }, ...data } });

  it("lets only one of several concurrent workers claim a campaign", async () => {
    const stores = [new PrismaCampaignStateStore(first), new PrismaCampaignStateStore(second)];
    for (let round = 0; round < 20; round += 1) {
      const campaign = await create({ state: "SCHEDULED", scheduledAt: minutes(-1) });
      const claims = await Promise.all([...stores, ...stores, ...stores].map((store) => store.claimNext({ now, interruptedBefore })));
      expect(claims.filter(Boolean)).toEqual([{ id: campaign.id, organizationId, recovered: false }]);
    }
  });

  it("claims overdue campaigns oldest first and ignores the rest", async () => {
    const later = await create({ state: "SCHEDULED", scheduledAt: minutes(-1) });
    const earlier = await create({ state: "SCHEDULED", scheduledAt: minutes(-600) });
    await create({ state: "SCHEDULED", scheduledAt: minutes(1) });
    await create({ state: "PAUSED", scheduledAt: minutes(-5) });
    await create({ state: "CANCELLED", scheduledAt: minutes(-5) });
    await create({ state: "DRAFT" });
    const store = new PrismaCampaignStateStore(first);

    expect((await store.claimNext({ now, interruptedBefore }))?.id).toBe(earlier.id);
    expect((await store.claimNext({ now, interruptedBefore }))?.id).toBe(later.id);
    await expect(store.claimNext({ now, interruptedBefore })).resolves.toBeNull();
  });

  it("recovers a scheduled start that was interrupted, once", async () => {
    const interrupted = await create({ state: "QUEUED", scheduledAt: minutes(-30), updatedAt: minutes(-10) });
    await create({ state: "QUEUED", scheduledAt: minutes(-30), updatedAt: minutes(-1) });
    const store = new PrismaCampaignStateStore(first);

    await expect(store.claimNext({ now, interruptedBefore })).resolves.toEqual({ id: interrupted.id, organizationId, recovered: true });
    await expect(store.claimNext({ now, interruptedBefore })).resolves.toBeNull();
  });

  it("records the start time of a manual send, so an interrupted one can be finished", async () => {
    const draft = await create({ state: "DRAFT" });
    const future = await create({ state: "SCHEDULED", scheduledAt: new Date("2030-01-01T00:00:00.000Z") });
    const store = new PrismaCampaignStateStore(first);
    await store.transition(draft.id, "DRAFT", "QUEUED");
    await store.transition(future.id, "SCHEDULED", "QUEUED");

    const later = new Date(Date.now() + 10 * 60_000);
    const recovered = [await store.claimNext({ now: later, interruptedBefore: later }), await store.claimNext({ now: later, interruptedBefore: later })];
    expect(recovered.map((claim) => claim?.id).sort()).toEqual([draft.id, future.id].sort());
  });

  it("stores the failure reason only while the campaign is being started", async () => {
    const queued = await create({ state: "QUEUED", scheduledAt: minutes(-1) });
    const cancelled = await create({ state: "CANCELLED", scheduledAt: minutes(-1) });
    const store = new PrismaCampaignStateStore(first);

    await expect(store.fail(queued.id, "Template is not approved.")).resolves.toBe(true);
    await expect(store.fail(cancelled.id, "ignored")).resolves.toBe(false);
    await expect(first.campaign.findUnique({ where: { id: queued.id } })).resolves.toMatchObject({ state: "FAILED", failureReason: "Template is not approved." });
  });
});
