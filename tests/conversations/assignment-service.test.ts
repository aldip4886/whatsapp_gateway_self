import { describe, expect, it, vi } from "vitest";
import { AssignmentChangedError, AssignmentService } from "../../src/modules/conversations/application/assignment-service.js";
import type { AssignmentStore } from "../../src/modules/conversations/domain/assignment.js";
import type { AuthorizationContext, PlatformRole } from "../../src/platform/auth/rbac.js";

const conversationId = "00000000-0000-4000-8000-0000000000aa";
const ani = "00000000-0000-4000-8000-000000000001";
const budi = "00000000-0000-4000-8000-000000000002";
const context = (role: PlatformRole = "AGENT", userId = ani): AuthorizationContext => ({ userId, organizationId: "org-1", roles: [role] });

function harness(result: Awaited<ReturnType<AssignmentStore["assign"]>> = { kind: "assigned", assignee: { id: ani, name: "Ani" } }) {
  const store = {
    assign: vi.fn(async () => result),
    setStatus: vi.fn(async () => true),
    listAssignees: vi.fn(async () => [{ id: ani, name: "Ani" }]),
  } satisfies AssignmentStore;
  return { store, service: new AssignmentService(store) };
}

describe("assignment service", () => {
  it("assigns only to members who can answer conversations, and names the actor", async () => {
    const { store, service } = harness();
    await expect(service.assign(context(), conversationId, { assigneeId: ani, expectedAssigneeId: null })).resolves.toEqual({ assignee: { id: ani, name: "Ani" } });
    expect(store.assign).toHaveBeenCalledWith({
      organizationId: "org-1", conversationId, actorId: ani, assigneeId: ani, expectedAssigneeId: null, eligibleRoles: ["ADMIN", "AGENT"],
    });
    await service.listAssignees(context("ADMIN"));
    expect(store.listAssignees).toHaveBeenCalledWith("org-1", ["ADMIN", "AGENT"]);
  });

  it("tells who owns a conversation that someone else changed first", async () => {
    const { service } = harness({ kind: "stale", assignee: { id: budi, name: "Budi" } });
    const attempt = service.assign(context(), conversationId, { assigneeId: ani, expectedAssigneeId: null });
    await expect(attempt).rejects.toBeInstanceOf(AssignmentChangedError);
    await expect(attempt).rejects.toMatchObject({ assignee: { id: budi, name: "Budi" } });
  });

  it("refuses unknown conversations, ineligible members and malformed IDs", async () => {
    await expect(harness({ kind: "not_found" }).service.assign(context(), conversationId, { assigneeId: null, expectedAssigneeId: ani })).rejects.toThrow("Conversation was not found.");
    await expect(harness({ kind: "invalid_assignee" }).service.assign(context(), conversationId, { assigneeId: budi, expectedAssigneeId: null })).rejects.toThrow(/^Invalid assigneeId/);
    const { store, service } = harness();
    await expect(service.assign(context(), "x", { assigneeId: ani, expectedAssigneeId: null })).rejects.toThrow("Conversation was not found.");
    await expect(service.assign(context(), conversationId, { assigneeId: "x", expectedAssigneeId: null })).rejects.toThrow(/^Invalid assigneeId/);
    await expect(service.assign(context(), conversationId, { assigneeId: ani, expectedAssigneeId: "x" })).rejects.toThrow(/^Invalid expectedAssigneeId/);
    expect(store.assign).not.toHaveBeenCalled();
  });

  it("needs the assign permission to assign and the write permission to resolve", async () => {
    const { store, service } = harness();
    await expect(service.assign(context("ANALYST"), conversationId, { assigneeId: ani, expectedAssigneeId: null })).rejects.toThrow("Permission denied: conversation:assign");
    await expect(service.listAssignees(context("CAMPAIGN_MANAGER"))).rejects.toThrow("Permission denied");
    await expect(service.setStatus(context("ANALYST"), conversationId, "RESOLVED")).rejects.toThrow("Permission denied: conversation:write");
    expect(store.assign).not.toHaveBeenCalled();
    expect(store.setStatus).not.toHaveBeenCalled();
  });

  it("resolves and reopens a conversation", async () => {
    const { store, service } = harness();
    await service.setStatus(context(), conversationId, "RESOLVED");
    await service.setStatus(context(), conversationId, "OPEN");
    expect(store.setStatus.mock.calls).toEqual([
      [{ organizationId: "org-1", conversationId, actorId: ani, status: "RESOLVED" }],
      [{ organizationId: "org-1", conversationId, actorId: ani, status: "OPEN" }],
    ]);
    await expect(service.setStatus(context(), conversationId, "CLOSED")).rejects.toThrow(/^Invalid status/);
    store.setStatus.mockResolvedValueOnce(false);
    await expect(service.setStatus(context(), conversationId, "OPEN")).rejects.toThrow("Conversation was not found.");
  });
});
