import { describe, expect, it, vi } from "vitest";
import { ReplyRefusedError } from "../../src/modules/conversations/application/reply-service.js";
import { AssignmentChangedError } from "../../src/modules/conversations/application/assignment-service.js";
import { handleApiRequest, type ApiDependencies } from "../../src/api/v1/router.js";
import type { AuthorizationContext } from "../../src/platform/auth/rbac.js";
import type { ContactInput } from "../../src/modules/contacts/domain/contact.js";

function dependencies(): ApiDependencies {
  return {
    authenticator: { authenticate: async () => ({ userId: "user-1", organizationId: "org-1", roles: ["CAMPAIGN_MANAGER"] as const }) },
    campaigns: { dispatchCampaign: async () => ({ campaignId: "campaign-1", queued: 1, suppressed: 0 }) } as never,
    contacts: { create: async (_context: AuthorizationContext, input: Omit<ContactInput, "organizationId">) => ({ id: "contact-1", organizationId: "org-1", phoneE164: input.phone, createdAt: new Date(), updatedAt: new Date() }) } as never,
  };
}

describe("v1 API router", () => {
  it("dispatches a campaign through the application service", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/campaign-1/dispatch", { method: "POST" }), dependencies());
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ campaignId: "campaign-1", queued: 1, suppressed: 0 });
  });

  it("schedules a campaign with a future ISO timestamp", async () => {
    let scheduled: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/campaign-1/schedule", {
      method: "POST",
      body: JSON.stringify({ scheduledAt: "2026-12-05T10:00:00.000Z" }),
    }), {
      ...dependencies(),
      campaigns: {
        scheduleCampaign: async (_context: AuthorizationContext, campaignId: string, scheduledAt: Date) => { scheduled = { campaignId, scheduledAt }; },
      } as never,
    });

    expect(response.status).toBe(202);
    expect(scheduled).toEqual({ campaignId: "campaign-1", scheduledAt: new Date("2026-12-05T10:00:00.000Z") });
  });

  it("renders a personalized campaign preview and reports missing variables", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/preview", {
      method: "POST",
      body: JSON.stringify({ body: "Halo {{firstName}}, {{code}}.", variables: { firstName: "Ari" } }),
    }), dependencies());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ rendered: "Halo Ari, {{code}}.", missingVariables: ["code"] });
  });

  it("accepts contact fields in template variables and previews real recipients", async () => {
    const inputs: unknown[] = [];
    const campaigns = {
      createDraft: async (_context: AuthorizationContext, input: unknown) => { inputs.push(input); return { id: "campaign-1" }; },
      previewRecipients: async (_context: AuthorizationContext, input: unknown) => { inputs.push(input); return { recipientCount: 1, missingCount: 0, samples: [] }; },
    } as never;
    const message = { kind: "template", templateId: "welcome", language: "id", variables: { "1": { field: "name", fallback: "Anda" }, "2": "Excel" } };
    const post = (path: string, body: unknown) => handleApiRequest(new Request(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body) }), { ...dependencies(), campaigns });

    expect((await post("/api/v1/campaigns", { name: "P", senderId: "s", tagIds: ["t"], message })).status).toBe(201);
    const preview = await post("/api/v1/campaigns/preview/recipients", { tagIds: ["t"], message });
    expect(preview.status).toBe(200);
    expect(inputs).toEqual([{ name: "P", senderId: "s", tagIds: ["t"], message }, { tagIds: ["t"], message }]);

    for (const variable of [{ field: "phoneE164" }, { field: "column" }, { field: "column", column: 1 }, { field: "name", fallback: 1 }, 5, null]) {
      expect((await post("/api/v1/campaigns", { name: "P", senderId: "s", tagIds: ["t"], message: { ...message, variables: { "1": variable } } })).status).toBe(400);
    }
    expect((await post("/api/v1/campaigns/preview/recipients", { message })).status).toBe(400);
  });

  it("previews, saves, lists and deletes participant lists", async () => {
    const calls: unknown[] = [];
    const participantLists = {
      preview: async (_context: AuthorizationContext, file: { name: string }, mapping: unknown) => { calls.push(["preview", file.name, mapping]); return { headers: [] }; },
      create: async (_context: AuthorizationContext, input: { name: string; mapping: unknown }) => { calls.push(["create", input.name, input.mapping]); return { id: "list-1" }; },
      list: async () => [{ id: "list-1" }],
      remove: async (_context: AuthorizationContext, id: string) => { calls.push(["remove", id]); },
    } as never;
    const send = (method: string, path: string, body?: unknown) => handleApiRequest(new Request(`http://localhost/api/v1/participant-lists${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }), { ...dependencies(), participantLists });
    const file = { fileName: "p.csv", contentBase64: "TmFtYQ==" };

    expect((await send("POST", "/preview", file)).status).toBe(200);
    expect((await send("POST", "/preview", { ...file, mapping: { phone: "WA", consent: "Setuju" } })).status).toBe(200);
    expect((await send("POST", "", { ...file, name: "P", mapping: { phone: "WA" } })).status).toBe(201);
    expect((await send("GET", "")).status).toBe(200);
    expect((await send("DELETE", "/list-1")).status).toBe(204);
    expect(calls).toEqual([["preview", "p.csv", undefined], ["preview", "p.csv", { phone: "WA", consent: "Setuju" }], ["create", "P", { phone: "WA" }], ["remove", "list-1"]]);

    expect((await send("POST", "", { ...file, name: "P" })).status).toBe(400);
    expect((await send("POST", "/preview", { ...file, mapping: { phone: 1 } })).status).toBe(400);
    expect((await send("POST", "/preview", { fileName: "p.csv" })).status).toBe(400);
  });

  it("previews a catalog template body by template ID and language", async () => {
    let previewInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/preview", {
      method: "POST",
      body: JSON.stringify({ templateId: "welcome_v2", language: "id", variables: { "1": "Ari" } }),
    }), {
      ...dependencies(),
      templates: { previewAuthorized: async (_context: AuthorizationContext, input: unknown) => { previewInput = input; return { rendered: "Hai Ari", missingVariables: [] }; } } as never,
    });

    expect(response.status).toBe(200);
    expect(previewInput).toEqual({ templateId: "welcome_v2", language: "id", variables: { "1": "Ari" } });
    await expect(response.json()).resolves.toEqual({ rendered: "Hai Ari", missingVariables: [] });
  });

  it("creates a contact and validates the request body", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts", { method: "POST", body: JSON.stringify({ phone: "+628120000001" }) }), dependencies());
    expect(response.status).toBe(201);
  });

  it("returns 400 for a missing contact phone", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts", { method: "POST", body: "{}" }), dependencies());
    expect(response.status).toBe(400);
  });

  it("returns 429 when the caller exceeds the rate limit", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost/api/v1/contacts", { method: "POST", body: JSON.stringify({ phone: "+628120000001" }) }),
      { ...dependencies(), rateLimiter: { allow: async () => false } },
    );
    expect(response.status).toBe(429);
  });

  it("serves readiness without authentication", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost/health/ready"),
      { ...dependencies(), health: { readiness: async () => ({ ready: true, checks: { database: "ok", redis: "ok" } }) } as never },
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ready: true });
  });

  it("serves organization-scoped campaign metrics and CSV exports", async () => {
    const filters: unknown[] = [];
    const analytics = {
      report: async (_context: AuthorizationContext, filter: unknown) => { filters.push(filter); return [{ campaignId: "campaign-1", delivered: 1 }]; },
      exportCsv: async (_context: AuthorizationContext, filter: unknown) => { filters.push(filter); return '"campaign_id"\r\n'; },
    };
    const deps = { ...dependencies(), analytics: analytics as never };
    const metrics = await handleApiRequest(new Request("http://localhost/api/v1/analytics/campaigns?campaignId=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa&from=2026-11-01T00:00:00.000Z"), deps);
    const csv = await handleApiRequest(new Request("http://localhost/api/v1/analytics/campaigns/export.csv?campaignId=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"), deps);

    expect(metrics.status).toBe(200);
    await expect(metrics.json()).resolves.toMatchObject({ campaigns: [{ delivered: 1 }] });
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(filters).toHaveLength(2);
  });

  it("records consent changes through the authorized contact route", async () => {
    let consentInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/consent", {
      method: "POST",
      body: JSON.stringify({ senderId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", status: "OPTED_OUT", source: "chat", scope: "service-updates" }),
    }), {
      ...dependencies(),
      consent: { record: async (_context: AuthorizationContext, input: unknown) => { consentInput = input; return { id: "consent-1" }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(consentInput).toMatchObject({ status: "OPTED_OUT", scope: "service-updates" });
  });

  it("assigns a tag to a contact through an authorized route", async () => {
    let assignment: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts/contact-1/tags", {
      method: "POST",
      body: JSON.stringify({ name: "Pelanggan Baru" }),
    }), {
      ...dependencies(),
      tags: { assign: async (_context: AuthorizationContext, contactId: string, name: string) => { assignment = { contactId, name }; return { id: "tag-1", organizationId: "org-1", name, key: "pelanggan baru" }; } } as never,
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ id: "tag-1", key: "pelanggan baru" });
    expect(assignment).toEqual({ contactId: "contact-1", name: "Pelanggan Baru" });
  });

  it("adds a contact to a group through an authorized route", async () => {
    let member: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts/contact-1/groups", {
      method: "POST",
      body: JSON.stringify({ name: "Webinar" }),
    }), {
      ...dependencies(),
      groups: { addMember: async (_context: AuthorizationContext, contactId: string, name: string) => { member = { contactId, name }; return { id: "group-1", organizationId: "org-1", name, key: "webinar" }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(member).toEqual({ contactId: "contact-1", name: "Webinar" });
  });

  it("creates a saved segment through an authorized route", async () => {
    let segmentInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/segments", {
      method: "POST",
      body: JSON.stringify({
        name: "Webinar aktif",
        match: "ALL",
        tagIds: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"],
        groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
      }),
    }), {
      ...dependencies(),
      segments: { create: async (_context: AuthorizationContext, input: unknown) => { segmentInput = input; return { id: "segment-1", organizationId: "org-1", ...input as object }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(segmentInput).toMatchObject({ match: "ALL", tagIds: ["aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"] });
  });

  it("passes saved segment contact-field rules through an authorized route", async () => {
    let segmentInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/segments", {
      method: "POST",
      body: JSON.stringify({ name: "Jakarta", match: "ANY", fieldRules: [{ field: "phoneE164", operator: "STARTS_WITH", value: "+6221" }] }),
    }), {
      ...dependencies(),
      segments: { create: async (_context: AuthorizationContext, input: unknown) => { segmentInput = input; return { id: "segment-1", organizationId: "org-1", ...input as object }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(segmentInput).toMatchObject({ fieldRules: [{ field: "phoneE164", operator: "STARTS_WITH", value: "+6221" }] });
  });

  it("rejects malformed saved segment contact-field rules", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/segments", {
      method: "POST",
      body: JSON.stringify({ name: "Broken", match: "ANY", fieldRules: [{ field: "name", value: 42 }] }),
    }), {
      ...dependencies(),
      segments: { create: async () => { throw new Error("not expected"); } } as never,
    });

    expect(response.status).toBe(400);
  });

  it("lists saved segments through an authorized route", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/segments"), {
      ...dependencies(),
      segments: { list: async () => [{ id: "segment-1", organizationId: "org-1", name: "Webinar", key: "webinar", match: "ANY", tagIds: [], groupIds: [] }] } as never,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject([{ id: "segment-1", name: "Webinar" }]);
  });

  it("updates a saved segment through an authorized route", async () => {
    let segmentInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/segments/segment-1", {
      method: "PATCH",
      body: JSON.stringify({ name: "Webinar 2027", match: "ANY", groupIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"] }),
    }), {
      ...dependencies(),
      segments: { update: async (_context: AuthorizationContext, segmentId: string, input: unknown) => { segmentInput = { segmentId, input }; return { id: segmentId, organizationId: "org-1", ...input as object }; } } as never,
    });

    expect(response.status).toBe(200);
    expect(segmentInput).toMatchObject({ segmentId: "segment-1", input: { match: "ANY" } });
  });

  it("updates a template catalog entry through an authorized route", async () => {
    let catalogInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/templates/welcome_v2", {
      method: "PUT",
      body: JSON.stringify({ name: "Welcome", language: "id", category: "UTILITY", status: "PENDING", variables: ["firstName"], body: "Halo {{firstName}}" }),
    }), {
      ...dependencies(),
      templates: {
        upsertAuthorized: async (_context: AuthorizationContext, input: unknown) => {
          catalogInput = input;
          return { id: "template-1", organizationId: "org-1", providerTemplateId: "welcome_v2", ...input as object };
        },
      } as never,
    });

    expect(response.status).toBe(200);
    expect(catalogInput).toMatchObject({ providerTemplateId: "welcome_v2", variables: ["firstName"], body: "Halo {{firstName}}" });
  });

  it("lists tags and groups for audience selection", async () => {
    const extra = {
      tags: { list: async () => [{ id: "tag-1", name: "VIP" }] },
      groups: { list: async () => [{ id: "group-1", name: "Jakarta" }] },
    } as never;
    const tags = await handleApiRequest(new Request("http://localhost/api/v1/tags"), { ...dependencies(), ...extra as object });
    const groups = await handleApiRequest(new Request("http://localhost/api/v1/groups"), { ...dependencies(), ...extra as object });

    await expect(tags.json()).resolves.toEqual([{ id: "tag-1", name: "VIP" }]);
    await expect(groups.json()).resolves.toEqual([{ id: "group-1", name: "Jakarta" }]);
  });

  it("lists active senders for the draft form", async () => {
    const senders = [{ id: "sender-1", displayName: "Toko Maju", providerPhoneNumberId: "1234567890" }];
    const response = await handleApiRequest(new Request("http://localhost/api/v1/senders"), { ...dependencies(), senders: { listActive: async () => senders } } as never);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(senders);
  });

  it("reports the state a resumed campaign returns to", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/campaign-1/resume", { method: "POST" }), {
      ...dependencies(),
      campaigns: { resumeCampaign: async () => "SCHEDULED" } as never,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ campaignId: "campaign-1", state: "SCHEDULED" });
  });

  it("lists recent WhatsApp account events with an optional limit", async () => {
    let requestedLimit: unknown;
    const events = [{ id: "event-1", wabaProviderAccountId: "meta-waba-1", field: "account_update", event: "ACCOUNT_RESTRICTION", details: {}, occurredAt: "2026-12-16T09:00:00.000Z" }];
    const response = await handleApiRequest(new Request("http://localhost/api/v1/operations/account-events?limit=5"), {
      ...dependencies(),
      accountEvents: { listRecent: async (_context: AuthorizationContext, limit?: number) => { requestedLimit = limit; return events; } } as never,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ events });
    expect(requestedLimit).toBe(5);
  });

  it("lists conversations and reads one, passing the page and cursor on", async () => {
    const calls: unknown[] = [];
    const conversations = {
      list: async (_context: AuthorizationContext, query: unknown) => { calls.push(query); return { conversations: [], total: 0, page: 2, limit: 10 }; },
      get: async (_context: AuthorizationContext, id: string, query: unknown) => { calls.push({ id, query }); return { conversation: { id }, messages: [], nextCursor: null }; },
    } as never;
    const get = (path: string) => handleApiRequest(new Request(`http://localhost/api/v1/conversations${path}`), { ...dependencies(), conversations });

    expect((await get("?page=2&limit=10")).status).toBe(200);
    await expect((await get("/conversation-1?before=abc&limit=5")).json()).resolves.toMatchObject({ conversation: { id: "conversation-1" }, nextCursor: null });
    expect(calls).toEqual([{ page: 2, limit: 10 }, { id: "conversation-1", query: { before: "abc", limit: 5 } }]);
    expect((await get("?page=x")).status).toBe(400);
    await get("?query=budi");
    expect(calls.at(-1)).toEqual({ page: 1, limit: 25, search: "budi" });
    await get("?view=mine");
    expect(calls.at(-1)).toEqual({ page: 1, limit: 25, view: "mine" });
    await get("?label=tag-1");
    expect(calls.at(-1)).toEqual({ page: 1, limit: 25, label: "tag-1" });
  });

  it("shows the contact panel, changes labels and adds notes", async () => {
    const panel = vi.fn(async () => ({ conversationId: "c-1", labels: [] }));
    const addLabel = vi.fn(async (_context: AuthorizationContext, _id: string, _name: string) => ({ labels: [{ id: "t-1", name: "VIP" }] }));
    const removeLabel = vi.fn(async (_context: AuthorizationContext, _id: string, _tagId: string) => ({ labels: [] }));
    const addNote = vi.fn(async (_context: AuthorizationContext, _id: string, text: string) => ({ id: "n-1", text }));
    const listLabels = vi.fn(async () => [{ id: "t-1", name: "VIP" }]);
    const api = { ...dependencies(), conversationContext: { panel, addLabel, removeLabel, addNote, listLabels } as never };
    const call = (method: string, path: string, body?: unknown) =>
      handleApiRequest(new Request(`http://localhost/api/v1/${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), api);

    await expect((await call("GET", "conversations/c-1/contact")).json()).resolves.toEqual({ conversationId: "c-1", labels: [] });
    await expect((await call("POST", "conversations/c-1/labels", { name: "VIP" })).json()).resolves.toEqual({ labels: [{ id: "t-1", name: "VIP" }] });
    expect((await call("POST", "conversations/c-1/labels", {})).status).toBe(400);
    await expect((await call("DELETE", "conversations/c-1/labels/t-1")).json()).resolves.toEqual({ labels: [] });
    const created = await call("POST", "conversations/c-1/notes", { text: "Sudah ditelepon" });
    expect(created.status).toBe(201);
    expect((await call("POST", "conversations/c-1/notes", { text: 1 })).status).toBe(400);
    await expect((await call("GET", "conversation-labels")).json()).resolves.toEqual({ labels: [{ id: "t-1", name: "VIP" }] });
    expect(addLabel.mock.calls.map(([, id, name]) => [id, name])).toEqual([["c-1", "VIP"]]);
    expect(removeLabel.mock.calls.map(([, id, tagId]) => [id, tagId])).toEqual([["c-1", "t-1"]]);
    expect(addNote.mock.calls.map(([, id, text]) => [id, text])).toEqual([["c-1", "Sudah ditelepon"]]);
  });

  it("assigns, resolves and lists the members who can take conversations", async () => {
    const assign = vi.fn(async (_context: AuthorizationContext, _id: string, _input: unknown) => ({ assignee: { id: "m-1", name: "Ani" } }));
    const setStatus = vi.fn(async () => undefined);
    const listAssignees = vi.fn(async () => [{ id: "m-1", name: "Ani" }]);
    const api = { ...dependencies(), assignments: { assign, setStatus, listAssignees } as never };
    const post = (path: string, body: unknown) => handleApiRequest(new Request(`http://localhost/api/v1/conversations/c-1/${path}`, { method: "POST", body: JSON.stringify(body) }), api);

    await expect((await post("assignment", { assigneeId: "m-1", expectedAssigneeId: null })).json()).resolves.toEqual({ assignee: { id: "m-1", name: "Ani" } });
    expect(assign.mock.calls.map(([, id, input]) => [id, input])).toEqual([["c-1", { assigneeId: "m-1", expectedAssigneeId: null }]]);
    for (const body of [{ assigneeId: "m-1" }, { expectedAssigneeId: null }, { assigneeId: 1, expectedAssigneeId: null }]) expect((await post("assignment", body)).status).toBe(400);

    assign.mockRejectedValueOnce(new AssignmentChangedError({ id: "m-2", name: "Budi" }));
    const stale = await post("assignment", { assigneeId: "m-1", expectedAssigneeId: null });
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({ code: "ASSIGNMENT_CHANGED", assignee: { id: "m-2", name: "Budi" } });

    expect((await post("status", { status: "RESOLVED" })).status).toBe(204);
    expect((await post("status", {})).status).toBe(400);
    expect(setStatus).toHaveBeenCalledOnce();
    await expect((await handleApiRequest(new Request("http://localhost/api/v1/conversation-assignees"), api)).json()).resolves.toEqual({ members: [{ id: "m-1", name: "Ani" }] });
  });

  it("accepts replies and read marks, and explains a refused reply with a code", async () => {
    const send = vi.fn(async (_context: AuthorizationContext, _id: string, _input: unknown) => ({ id: "reply-1" }));
    const markRead = vi.fn(async () => undefined);
    const api = { ...dependencies(), replies: { send, listTemplates: async () => [] } as never, conversations: { markRead } as never };
    const post = (path: string, body: unknown) => handleApiRequest(new Request(`http://localhost/api/v1/conversations/c-1/${path}`, { method: "POST", body: JSON.stringify(body) }), api);
    const template = { kind: "template", templateId: "a", language: "id", variables: { "1": "x" } };

    expect((await post("replies", { key: "k", message: { kind: "text", body: "Baik" } })).status).toBe(202);
    expect((await post("replies", { key: "k", message: template })).status).toBe(202);
    expect(send.mock.calls.map(([, id, input]) => [id, input])).toEqual([["c-1", { key: "k", message: { kind: "text", body: "Baik" } }], ["c-1", { key: "k", message: template }]]);
    for (const body of [{ message: template }, { key: "k" }, { key: "k", message: { kind: "media", mediaType: "image", url: "https://x" } }, { key: "k", message: { ...template, variables: { "1": { field: "name" } } } }]) {
      expect((await post("replies", body)).status).toBe(400);
    }
    expect((await post("read", { count: 3 })).status).toBe(204);
    expect((await post("read", { count: "3" })).status).toBe(400);
    expect(markRead).toHaveBeenCalledOnce();

    send.mockRejectedValueOnce(new ReplyRefusedError("WINDOW_CLOSED"));
    const refused = await post("replies", { key: "k", message: { kind: "text", body: "Baik" } });
    expect(refused.status).toBe(409);
    await expect(refused.json()).resolves.toMatchObject({ code: "WINDOW_CLOSED" });
    await expect((await handleApiRequest(new Request("http://localhost/api/v1/reply-templates"), api)).json()).resolves.toEqual({ templates: [] });
  });

  it("rejects a non-numeric account event limit", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/operations/account-events?limit=abc"), {
      ...dependencies(),
      accountEvents: { listRecent: async () => [] } as never,
    });

    expect(response.status).toBe(400);
  });

  it("lists campaigns filtered by state", async () => {
    let query: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns?state=DRAFT"), {
      ...dependencies(),
      campaignQueries: { list: async (_context: AuthorizationContext, input: unknown) => { query = input; return [{ id: "campaign-1", name: "Promo", state: "DRAFT" }]; } } as never,
    });

    expect(response.status).toBe(200);
    expect(query).toEqual({ state: "DRAFT" });
    await expect(response.json()).resolves.toMatchObject([{ id: "campaign-1" }]);
  });

  it("returns one campaign with its message and audience", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/campaign-1"), {
      ...dependencies(),
      campaignQueries: { get: async (_context: AuthorizationContext, id: string) => ({ id, name: "Promo", audience: { source: "tags", ids: ["t-1"] } }) } as never,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ id: "campaign-1", audience: { source: "tags" } });
  });

  it("explains that template sync needs Meta configuration when it is not set up", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/templates/sync", { method: "POST" }), dependencies());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "Template synchronization is not configured. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID." });
  });

  it("lists the template catalog through an authorized route", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/templates"), {
      ...dependencies(),
      templates: { listAuthorized: async () => [{ id: "template-1", providerTemplateId: "welcome_v2", name: "welcome_v2", language: "id" }] } as never,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject([{ providerTemplateId: "welcome_v2", language: "id" }]);
  });

  it("synchronizes the template catalog from the provider through an authorized route", async () => {
    const response = await handleApiRequest(new Request("http://localhost/api/v1/templates/sync", { method: "POST" }), {
      ...dependencies(),
      templateSync: { sync: async (context: AuthorizationContext) => ({ created: context.organizationId === "org-1" ? 1 : 0, updated: 0, unchanged: 0, deactivated: 0, skipped: [] }) },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ created: 1, updated: 0, unchanged: 0, deactivated: 0, skipped: [] });
  });

  it("creates a media campaign draft through the API", async () => {
    let draftInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns", {
      method: "POST",
      body: JSON.stringify({
        name: "Terms update",
        senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        contactIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
        message: { kind: "media", mediaType: "document", url: "https://cdn.example.test/terms.pdf", fileName: "terms.pdf" },
      }),
    }), {
      ...dependencies(),
      campaigns: {
        createDraft: async (_context: AuthorizationContext, input: unknown) => { draftInput = input; return { id: "campaign-1" }; },
      } as never,
    });

    expect(response.status).toBe(201);
    expect(draftInput).toMatchObject({ message: { kind: "media", mediaType: "document" } });
  });

  it("creates an approved template campaign draft through the API", async () => {
    let draftInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns", {
      method: "POST",
      body: JSON.stringify({
        name: "Welcome",
        senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        contactIds: ["bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"],
        message: { kind: "template", templateId: "welcome_v2", language: "id", variables: { firstName: "Ari" } },
      }),
    }), {
      ...dependencies(),
      campaigns: { createDraft: async (_context: AuthorizationContext, input: unknown) => { draftInput = input; return { id: "campaign-1" }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(draftInput).toMatchObject({ message: { kind: "template", templateId: "welcome_v2", variables: { firstName: "Ari" } } });
  });

  it("creates a campaign draft from tag IDs", async () => {
    let draftInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns", {
      method: "POST",
      body: JSON.stringify({
        name: "Tag audience",
        senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        tagIds: ["cccccccc-cccc-cccc-cccc-cccccccccccc"],
        message: { kind: "text", body: "Hello" },
      }),
    }), {
      ...dependencies(),
      campaigns: { createDraft: async (_context: AuthorizationContext, input: unknown) => { draftInput = input; return { id: "campaign-1" }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(draftInput).toMatchObject({ tagIds: ["cccccccc-cccc-cccc-cccc-cccccccccccc"] });
  });

  it("creates a campaign draft from group IDs", async () => {
    let draftInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns", {
      method: "POST",
      body: JSON.stringify({
        name: "Group audience",
        senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        groupIds: ["dddddddd-dddd-dddd-dddd-dddddddddddd"],
        message: { kind: "text", body: "Hello" },
      }),
    }), {
      ...dependencies(),
      campaigns: { createDraft: async (_context: AuthorizationContext, input: unknown) => { draftInput = input; return { id: "campaign-1" }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(draftInput).toMatchObject({ groupIds: ["dddddddd-dddd-dddd-dddd-dddddddddddd"] });
  });

  it("creates a campaign draft from saved segment IDs", async () => {
    let draftInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns", {
      method: "POST",
      body: JSON.stringify({
        name: "Segment audience",
        senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        segmentIds: ["eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"],
        message: { kind: "text", body: "Hello" },
      }),
    }), {
      ...dependencies(),
      campaigns: { createDraft: async (_context: AuthorizationContext, input: unknown) => { draftInput = input; return { id: "campaign-1" }; } } as never,
    });

    expect(response.status).toBe(201);
    expect(draftInput).toMatchObject({ segmentIds: ["eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"] });
  });

  it("updates a campaign draft through the API", async () => {
    let draftInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/campaigns/campaign-1", {
      method: "PATCH",
      body: JSON.stringify({
        name: "Updated campaign",
        senderId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        groupIds: ["dddddddd-dddd-dddd-dddd-dddddddddddd"],
        message: { kind: "text", body: "Updated" },
      }),
    }), {
      ...dependencies(),
      campaigns: { updateDraft: async (_context: AuthorizationContext, campaignId: string, input: unknown) => { draftInput = { campaignId, input }; return { id: campaignId }; } } as never,
    });

    expect(response.status).toBe(200);
    expect(draftInput).toMatchObject({ campaignId: "campaign-1", input: { groupIds: ["dddddddd-dddd-dddd-dddd-dddddddddddd"] } });
  });

  it("creates a contact import preview from bounded base64 input", async () => {
    let previewInput: unknown;
    const response = await handleApiRequest(new Request("http://localhost/api/v1/contacts/import/previews", {
      method: "POST",
      body: JSON.stringify({ fileName: "contacts.csv", contentBase64: Buffer.from("phone\n+628120000001").toString("base64"), mapping: { phone: "phone" } }),
    }), {
      ...dependencies(),
      contactImports: { preview: async (_context: AuthorizationContext, file: unknown, mapping: unknown) => { previewInput = { file, mapping }; return { id: "preview-1", totalRows: 1 }; } } as never,
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({ id: "preview-1" });
    expect(previewInput).toMatchObject({ file: { name: "contacts.csv" }, mapping: { phone: "phone" } });
  });

  it("commits a contact import preview and exposes contact listing and deletion", async () => {
    const calls: unknown[] = [];
    const deps = {
      ...dependencies(),
      contactImports: { commit: async (_context: AuthorizationContext, previewId: string) => ({ previewId, imported: 1, skipped: 0, errors: 0 }) } as never,
      contacts: {
        create: async () => { throw new Error("not expected"); },
        list: async (_context: AuthorizationContext, query: unknown) => { calls.push({ type: "list", query }); return { contacts: [], total: 0, page: 2, limit: 25 }; },
        remove: async (_context: AuthorizationContext, contactId: string) => { calls.push({ type: "remove", contactId }); },
      } as never,
    };

    const commit = await handleApiRequest(new Request("http://localhost/api/v1/contacts/import/previews/preview-1/commit", { method: "POST" }), deps);
    const list = await handleApiRequest(new Request("http://localhost/api/v1/contacts?query=Ari&page=2&limit=25"), deps);
    const remove = await handleApiRequest(new Request("http://localhost/api/v1/contacts/contact-1", { method: "DELETE" }), deps);

    expect(commit.status).toBe(200);
    expect(list.status).toBe(200);
    expect(remove.status).toBe(204);
    expect(calls).toEqual([{ type: "list", query: { query: "Ari", page: 2, limit: 25 } }, { type: "remove", contactId: "contact-1" }]);
  });

  it("rejects malformed import payloads and returns the same result when commit is retried", async () => {
    let commits = 0;
    const deps = {
      ...dependencies(),
      contactImports: {
        preview: async () => ({ id: "preview-1" }),
        commit: async (_context: AuthorizationContext, previewId: string) => { commits += 1; return { previewId, imported: 1, skipped: 0, errors: 0 }; },
      } as never,
    };
    const invalid = await handleApiRequest(new Request("http://localhost/api/v1/contacts/import/previews", {
      method: "POST", body: JSON.stringify({ fileName: "contacts.csv", contentBase64: "not base64!", mapping: { phone: "phone" } }),
    }), deps);
    const first = await handleApiRequest(new Request("http://localhost/api/v1/contacts/import/previews/preview-1/commit", { method: "POST" }), deps);
    const retry = await handleApiRequest(new Request("http://localhost/api/v1/contacts/import/previews/preview-1/commit", { method: "POST" }), deps);

    expect(invalid.status).toBe(400);
    await expect(first.json()).resolves.toEqual(await retry.json());
    expect(commits).toBe(2);
  });
});
