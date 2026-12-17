import { describe, expect, it, vi } from "vitest";
import { CampaignControls } from "../../src/modules/campaigns/application/campaign-controls.js";
import { HealthChecks } from "../../src/platform/health.js";

describe("CampaignControls", () => {
  it("transitions a campaign and records an audit event", async () => {
    const events: unknown[] = [];
    let state: "DRAFT" | "SCHEDULED" = "DRAFT";
    const controls = new CampaignControls(
      { get: async () => ({ id: "campaign-1", organizationId: "org-1", state }), transition: async (_id, _from, to) => { state = to as typeof state; } },
      { record: async (event) => { events.push(event); } },
    );

    await controls.transition("campaign-1", "SCHEDULED");
    expect(state).toBe("SCHEDULED");
    expect(events).toHaveLength(1);
  });

  it("rejects invalid transitions", async () => {
    const controls = new CampaignControls(
      { get: async () => ({ id: "campaign-1", organizationId: "org-1", state: "DRAFT" as const }), transition: async () => {} },
      { record: async () => {} },
    );

    await expect(controls.transition("campaign-1", "COMPLETED")).rejects.toMatchObject({ code: "INVALID_CAMPAIGN_TRANSITION" });
  });

  it("requires an administrator to approve and audits the decision", async () => {
    const events: unknown[] = [];
    let approved = false;
    const controls = new CampaignControls(
      {
        get: async () => ({ id: "campaign-1", organizationId: "org-1", state: "DRAFT" as const }),
        transition: async () => {},
        approve: async () => { const changed = !approved; approved = true; return changed; },
      },
      { record: async (event) => { events.push(event); } },
    );
    const admin = { userId: "admin-1", organizationId: "org-1", roles: ["ADMIN"] as const };
    await controls.approveAuthorized(admin, "campaign-1");
    await controls.approveAuthorized(admin, "campaign-1");

    expect(approved).toBe(true);
    expect(events).toHaveLength(1);
    await expect(controls.approveAuthorized({ ...admin, roles: ["CAMPAIGN_MANAGER"] }, "campaign-1")).rejects.toThrow("Permission denied: admin:write");
  });

  it("schedules a draft campaign at a future time and audits it", async () => {
    const events: unknown[] = [];
    let scheduledFor: Date | undefined;
    const controls = new CampaignControls(
      {
        get: async () => ({ id: "campaign-1", organizationId: "org-1", state: "DRAFT" as const }),
        transition: async () => {},
        schedule: async (_campaignId: string, _organizationId: string, value: Date) => { scheduledFor = value; return true; },
      },
      { record: async (event) => { events.push(event); } },
    );
    const target = new Date("2026-12-05T10:00:00.000Z");

    await controls.scheduleAuthorized({ userId: "manager-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] }, "campaign-1", target, new Date("2026-12-04T10:00:00.000Z"));

    expect(scheduledFor).toEqual(target);
    expect(events).toContainEqual(expect.objectContaining({ type: "campaign.scheduled" }));
  });

  describe("resume", () => {
    const manager = { userId: "manager-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const };
    function pausedCampaign(progress: { scheduledAt: Date | null; queuedRecipientCount: number }) {
      const transition = vi.fn(async () => {});
      const controls = new CampaignControls(
        { get: async () => ({ id: "campaign-1", organizationId: "org-1", state: "PAUSED" as const, ...progress }), transition },
        { record: async () => {} },
      );
      return { controls, transition };
    }

    it("returns a campaign paused before its start to SCHEDULED", async () => {
      const { controls, transition } = pausedCampaign({ scheduledAt: new Date("2026-12-20T03:00:00.000Z"), queuedRecipientCount: 0 });

      await expect(controls.resumeAuthorized(manager, "campaign-1")).resolves.toBe("SCHEDULED");
      expect(transition).toHaveBeenCalledWith("campaign-1", "PAUSED", "SCHEDULED");
    });

    it("returns a campaign paused while sending to RUNNING", async () => {
      const { controls, transition } = pausedCampaign({ scheduledAt: new Date("2026-12-01T03:00:00.000Z"), queuedRecipientCount: 5 });

      await expect(controls.resumeAuthorized(manager, "campaign-1")).resolves.toBe("RUNNING");
      expect(transition).toHaveBeenCalledWith("campaign-1", "PAUSED", "RUNNING");
    });

    it("rejects resuming a campaign that is not paused", async () => {
      const controls = new CampaignControls(
        { get: async () => ({ id: "campaign-1", organizationId: "org-1", state: "QUEUED" as const }), transition: async () => {} },
        { record: async () => {} },
      );

      await expect(controls.resumeAuthorized(manager, "campaign-1")).rejects.toMatchObject({ code: "INVALID_CAMPAIGN_TRANSITION" });
    });

    it("requires write permission and the same organization", async () => {
      const { controls } = pausedCampaign({ scheduledAt: null, queuedRecipientCount: 1 });

      await expect(controls.resumeAuthorized({ ...manager, roles: ["ANALYST"] }, "campaign-1")).rejects.toThrow("Permission denied");
      await expect(controls.resumeAuthorized({ ...manager, organizationId: "org-2" }, "campaign-1")).rejects.toMatchObject({ code: "CAMPAIGN_NOT_FOUND" });
    });
  });
});

describe("HealthChecks", () => {
  it("reports dependency failures without exposing error details", async () => {
    await expect(new HealthChecks([
      { name: "database", check: async () => {} },
      { name: "redis", check: async () => { throw new Error("secret connection details"); } },
    ]).readiness()).resolves.toEqual({ ready: false, checks: { database: "ok", redis: "failed" } });
  });
});
