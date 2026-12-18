import type { AuthorizationContext } from "../../platform/auth/rbac.js";
import { CampaignService } from "../../modules/campaigns/application/campaign-service.js";
import { ContactService } from "../../modules/contacts/application/contact-service.js";
import type { RateLimiter } from "../../platform/rate-limit.js";
import type { HealthChecks } from "../../platform/health.js";
import type { WhatsAppWebhookHttpHandler } from "../../modules/webhooks/application/http-webhook.js";
import type { CampaignAnalyticsService } from "../../modules/analytics/application/campaign-analytics.js";
import type { AnalyticsFilter } from "../../modules/analytics/domain/types.js";
import type { QueueOperations } from "../../platform/queue-operations.js";
import type { ConsentService } from "../../modules/contacts/application/consent-service.js";
import type { ContactImportService } from "../../modules/contacts/application/contact-import-service.js";
import type { ParticipantListService } from "../../modules/contacts/application/participant-list-service.js";
import type { ParticipantMapping } from "../../modules/contacts/domain/participant-list.js";
import type { TagService } from "../../modules/contacts/application/tag-service.js";
import type { GroupService } from "../../modules/contacts/application/group-service.js";
import type { SegmentService } from "../../modules/contacts/application/segment-service.js";
import type { SegmentFieldRule } from "../../modules/contacts/domain/segment.js";
import type { TemplateCatalog } from "../../modules/templates/application/template-catalog.js";
import type { TemplateSynchronizer } from "../../modules/templates/application/template-sync.js";
import type { CampaignQueryService } from "../../modules/campaigns/application/campaign-queries.js";
import type { SenderDirectory } from "../../modules/whatsapp/application/sender-directory.js";
import type { AccountEventLog } from "../../modules/whatsapp/application/account-event-log.js";
import type { ConversationContextService } from "../../modules/conversations/application/conversation-context-service.js";
import type { ConversationService } from "../../modules/conversations/application/conversation-service.js";
import { AssignmentChangedError, type AssignmentService } from "../../modules/conversations/application/assignment-service.js";
import { ReplyRefusedError, type ReplyService } from "../../modules/conversations/application/reply-service.js";
import type { ReplyMessage } from "../../modules/conversations/domain/reply.js";
import type { TeamService } from "../../modules/team/application/team-service.js";
import { handleSignInRequest, type SignInRoutes } from "./auth-routes.js";
import type { TemplateCategory, TemplateStatus } from "../../modules/templates/domain/types.js";
import type { CampaignAudienceInput } from "../../modules/campaigns/application/campaign-authoring.js";
import type { CampaignMessage, TemplateVariable } from "../../modules/campaigns/domain/personalization.js";
import { renderTemplatePreview } from "../../modules/templates/application/template-preview.js";

export interface RequestAuthenticator {
  authenticate(request: Request): Promise<AuthorizationContext>;
}

export type ApiDependencies = {
  authenticator: RequestAuthenticator;
  campaigns: CampaignService;
  contacts: ContactService;
  rateLimiter?: RateLimiter;
  health?: HealthChecks;
  webhook?: WhatsAppWebhookHttpHandler;
  analytics?: CampaignAnalyticsService;
  queueOperations?: QueueOperations;
  consent?: ConsentService;
  contactImports?: ContactImportService;
  participantLists?: Pick<ParticipantListService, "preview" | "create" | "list" | "remove">;
  tags?: TagService;
  groups?: GroupService;
  segments?: SegmentService;
  templates?: Pick<TemplateCatalog, "upsertAuthorized" | "previewAuthorized" | "listAuthorized">;
  templateSync?: Pick<TemplateSynchronizer, "sync">;
  campaignQueries?: Pick<CampaignQueryService, "list" | "get">;
  senders?: Pick<SenderDirectory, "listActive">;
  accountEvents?: Pick<AccountEventLog, "listRecent">;
  conversations?: Pick<ConversationService, "list" | "get" | "markRead">;
  replies?: Pick<ReplyService, "send" | "listTemplates">;
  assignments?: Pick<AssignmentService, "assign" | "setStatus" | "listAssignees">;
  conversationContext?: Pick<ConversationContextService, "panel" | "addLabel" | "removeLabel" | "addNote" | "listLabels">;
  team?: Pick<TeamService, "list" | "invite" | "changeRole" | "deactivate" | "describe">;
  /** Absent when Google sign-in is not configured. */
  signIn?: SignInRoutes;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

async function parseJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("body must be an object");
    return value as Record<string, unknown>;
  } catch {
    throw new Error("Invalid JSON body.");
  }
}

const TEMPLATE_SYNC_NOT_CONFIGURED = "Template synchronization is not configured. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID.";

export async function handleApiRequest(request: Request, dependencies: ApiDependencies): Promise<Response> {
  try {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health/ready" && dependencies.health) {
      const result = await dependencies.health.readiness();
      return json(result, result.ready ? 200 : 503);
    }
    if (url.pathname === "/webhooks/whatsapp" && dependencies.webhook) return dependencies.webhook.handle(request);
    const signInResponse = await handleSignInRequest(request, url, dependencies.signIn);
    if (signInResponse) return signInResponse;
    const context = await dependencies.authenticator.authenticate(request);
    if (dependencies.rateLimiter && !(await dependencies.rateLimiter.allow(context.userId))) {
      return json({ error: "Rate limit exceeded" }, 429);
    }

    if (request.method === "POST" && url.pathname === "/api/v1/contacts/import/previews" && dependencies.contactImports) {
      const body = await parseJson(request);
      if (typeof body.fileName !== "string" || typeof body.contentBase64 !== "string" || !isMapping(body.mapping)) {
        return json({ error: "fileName, contentBase64, and mapping.phone are required" }, 400);
      }
      const preview = await dependencies.contactImports.preview(context, { name: body.fileName, content: decodeBase64(body.contentBase64) }, body.mapping);
      return json(preview, 201);
    }

    if (url.pathname === "/api/v1/participant-lists" && request.method === "GET" && dependencies.participantLists) {
      return json(await dependencies.participantLists.list(context));
    }
    const isParticipantPreview = url.pathname === "/api/v1/participant-lists/preview";
    if (request.method === "POST" && (isParticipantPreview || url.pathname === "/api/v1/participant-lists") && dependencies.participantLists) {
      const body = await parseJson(request);
      const mapping = participantMapping(body.mapping);
      // A preview may leave the mapping out to have the columns recognized.
      const isMappingAcceptable = mapping !== undefined || (isParticipantPreview && body.mapping === undefined);
      if (typeof body.fileName !== "string" || typeof body.contentBase64 !== "string" || !isMappingAcceptable) {
        return json({ error: "fileName, contentBase64, and mapping.phone are required" }, 400);
      }
      const file = { name: body.fileName, content: decodeBase64(body.contentBase64) };
      if (isParticipantPreview) return json(await dependencies.participantLists.preview(context, file, mapping));
      if (typeof body.name !== "string" || !mapping) return json({ error: "name is required" }, 400);
      return json(await dependencies.participantLists.create(context, { name: body.name, file, mapping }), 201);
    }
    const participantListMatch = url.pathname.match(/^\/api\/v1\/participant-lists\/([^/]+)$/);
    if (request.method === "DELETE" && participantListMatch && dependencies.participantLists) {
      await dependencies.participantLists.remove(context, participantListMatch[1]!);
      return new Response(null, { status: 204 });
    }

    const importCommitMatch = url.pathname.match(/^\/api\/v1\/contacts\/import\/previews\/([^/]+)\/commit$/);
    if (request.method === "POST" && importCommitMatch && dependencies.contactImports) {
      return json(await dependencies.contactImports.commit(context, importCommitMatch[1]!), 200);
    }

    if (request.method === "GET" && url.pathname === "/api/v1/contacts") {
      const page = paginationValue(url, "page", 1);
      const limit = paginationValue(url, "limit", 25);
      return json(await dependencies.contacts.list(context, { ...(url.searchParams.has("query") ? { query: url.searchParams.get("query")! } : {}), page, limit }));
    }

    const contactMatch = url.pathname.match(/^\/api\/v1\/contacts\/([^/]+)$/);
    if (request.method === "DELETE" && contactMatch) {
      await dependencies.contacts.remove(context, contactMatch[1]!);
      return new Response(null, { status: 204 });
    }

    const contactTagMatch = url.pathname.match(/^\/api\/v1\/contacts\/([^/]+)\/tags$/);
    if (request.method === "POST" && contactTagMatch && dependencies.tags) {
      const body = await parseJson(request);
      if (typeof body.name !== "string") return json({ error: "name is required" }, 400);
      return json(await dependencies.tags.assign(context, contactTagMatch[1]!, body.name), 201);
    }

    const contactGroupMatch = url.pathname.match(/^\/api\/v1\/contacts\/([^/]+)\/groups$/);
    if (request.method === "POST" && contactGroupMatch && dependencies.groups) {
      const body = await parseJson(request);
      if (typeof body.name !== "string") return json({ error: "name is required" }, 400);
      return json(await dependencies.groups.addMember(context, contactGroupMatch[1]!, body.name), 201);
    }

    if (request.method === "GET" && url.pathname === "/api/v1/tags" && dependencies.tags) {
      return json(await dependencies.tags.list(context));
    }

    if (request.method === "GET" && url.pathname === "/api/v1/groups" && dependencies.groups) {
      return json(await dependencies.groups.list(context));
    }

    if (request.method === "POST" && url.pathname === "/api/v1/segments" && dependencies.segments) {
      const body = await parseJson(request);
      if (!isSegmentCreate(body)) return json({ error: "name, match, and optional string tagIds, groupIds, or fieldRules are required" }, 400);
      return json(await dependencies.segments.create(context, body), 201);
    }

    if (request.method === "GET" && url.pathname === "/api/v1/segments" && dependencies.segments) {
      return json(await dependencies.segments.list(context));
    }

    const segmentMatch = url.pathname.match(/^\/api\/v1\/segments\/([^/]+)$/);
    if (request.method === "PATCH" && segmentMatch && dependencies.segments) {
      const body = await parseJson(request);
      if (!isSegmentCreate(body)) return json({ error: "name, match, and optional string tagIds, groupIds, or fieldRules are required" }, 400);
      return json(await dependencies.segments.update(context, segmentMatch[1]!, body), 200);
    }

    if (request.method === "GET" && url.pathname === "/api/v1/analytics/campaigns" && dependencies.analytics) {
      const metrics = await dependencies.analytics.report(context, analyticsFilter(url));
      return json({ campaigns: metrics });
    }
    if (request.method === "GET" && url.pathname === "/api/v1/analytics/campaigns/export.csv" && dependencies.analytics) {
      const csv = await dependencies.analytics.exportCsv(context, analyticsFilter(url));
      return new Response(csv, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="campaign-results.csv"',
        },
      });
    }
    if (request.method === "GET" && url.pathname === "/api/v1/operations/queues" && dependencies.queueOperations) {
      return json({ queues: await dependencies.queueOperations.snapshot(context) });
    }
    if (request.method === "GET" && url.pathname === "/api/v1/operations/account-events" && dependencies.accountEvents) {
      return json({ events: await dependencies.accountEvents.listRecent(context, paginationValue(url, "limit", 20)) });
    }

    if (dependencies.team) {
      const teamResponse = await handleTeamRequest(request, url, context, dependencies.team);
      if (teamResponse) return teamResponse;
    }

    if (request.method === "GET" && url.pathname === "/api/v1/conversations" && dependencies.conversations) {
      return json(await dependencies.conversations.list(context, { page: paginationValue(url, "page", 1), limit: paginationValue(url, "limit", 25), ...(url.searchParams.has("query") ? { search: url.searchParams.get("query")! } : {}), ...(url.searchParams.has("view") ? { view: url.searchParams.get("view")! } : {}), ...(url.searchParams.has("label") ? { label: url.searchParams.get("label")! } : {}) }));
    }
    if (request.method === "GET" && url.pathname === "/api/v1/conversation-assignees" && dependencies.assignments) {
      return json({ members: await dependencies.assignments.listAssignees(context) });
    }
    if (request.method === "GET" && url.pathname === "/api/v1/reply-templates" && dependencies.replies) {
      return json({ templates: await dependencies.replies.listTemplates(context) });
    }
    if (dependencies.conversationContext) {
      const contextResponse = await handleConversationContextRequest(request, url, context, dependencies.conversationContext);
      if (contextResponse) return contextResponse;
    }
    const [, conversationId, conversationAction] = url.pathname.match(/^\/api\/v1\/conversations\/([^/]+)\/(replies|read|assignment|status)$/) ?? [];
    if (request.method === "POST" && conversationId && conversationAction === "replies" && dependencies.replies) {
      const { key, message: requested } = await parseJson(request);
      const message = replyMessage(requested);
      if (typeof key !== "string" || !message) return json({ error: "key and a text or template message are required" }, 400);
      return json(await dependencies.replies.send(context, conversationId, { key, message }), 202);
    }
    if (request.method === "POST" && conversationId && conversationAction === "read" && dependencies.conversations) {
      const { count } = await parseJson(request);
      if (typeof count !== "number") return json({ error: "count is required" }, 400);
      await dependencies.conversations.markRead(context, conversationId, count);
      return new Response(null, { status: 204 });
    }
    if (request.method === "POST" && conversationId && conversationAction === "assignment" && dependencies.assignments) {
      const { assigneeId, expectedAssigneeId } = await parseJson(request);
      if (!isMemberIdOrNull(assigneeId) || !isMemberIdOrNull(expectedAssigneeId)) return json({ error: "assigneeId and expectedAssigneeId are required; each is a member ID or null" }, 400);
      return json(await dependencies.assignments.assign(context, conversationId, { assigneeId, expectedAssigneeId }));
    }
    if (request.method === "POST" && conversationId && conversationAction === "status" && dependencies.assignments) {
      const { status } = await parseJson(request);
      if (typeof status !== "string") return json({ error: "status is required" }, 400);
      await dependencies.assignments.setStatus(context, conversationId, status);
      return new Response(null, { status: 204 });
    }
    const conversationMatch = url.pathname.match(/^\/api\/v1\/conversations\/([^/]+)$/);
    if (request.method === "GET" && conversationMatch && dependencies.conversations) {
      const before = url.searchParams.get("before");
      return json(await dependencies.conversations.get(context, conversationMatch[1]!, {
        ...(before === null ? {} : { before }),
        limit: paginationValue(url, "limit", 50),
      }));
    }

    if (request.method === "GET" && url.pathname === "/api/v1/templates" && dependencies.templates) {
      return json(await dependencies.templates.listAuthorized(context));
    }

    if (request.method === "POST" && url.pathname === "/api/v1/templates/sync") {
      if (!dependencies.templateSync) return json({ error: TEMPLATE_SYNC_NOT_CONFIGURED }, 503);
      return json(await dependencies.templateSync.sync(context), 200);
    }

    const templateMatch = url.pathname.match(/^\/api\/v1\/templates\/([^/]+)$/);
    if (request.method === "PUT" && templateMatch && dependencies.templates) {
      const body = await parseJson(request);
      if (!isTemplateUpdate(body)) {
        return json({ error: "name, language, category, status, and string variables are required" }, 400);
      }
      const template = await dependencies.templates.upsertAuthorized(context, {
        providerTemplateId: decodeURIComponent(templateMatch[1]!),
        name: body.name,
        language: body.language,
        category: body.category,
        status: body.status,
        variables: body.variables,
        ...(body.body === undefined ? {} : { body: body.body }),
        ...(body.parameterFormat === undefined ? {} : { parameterFormat: body.parameterFormat }),
      });
      return json(template, 200);
    }

    const consentMatch = url.pathname.match(/^\/api\/v1\/contacts\/([^/]+)\/consent$/);
    if (request.method === "POST" && consentMatch && dependencies.consent) {
      const body = await parseJson(request);
      if (typeof body.senderId !== "string" || (body.status !== "OPTED_IN" && body.status !== "OPTED_OUT") || typeof body.source !== "string" || typeof body.scope !== "string") {
        return json({ error: "senderId, status, source, and scope are required" }, 400);
      }
      const consent = await dependencies.consent.record(context, {
        contactId: consentMatch[1]!,
        senderId: body.senderId,
        status: body.status,
        source: body.source,
        scope: body.scope,
      });
      return json(consent, 201);
    }

    if (request.method === "POST" && url.pathname === "/api/v1/campaigns/preview") {
      const body = await parseJson(request);
      if (typeof body.templateId === "string" && typeof body.language === "string" && isStringRecord(body.variables) && dependencies.templates) {
        return json(await dependencies.templates.previewAuthorized(context, { templateId: body.templateId, language: body.language, variables: body.variables }));
      }
      if (typeof body.body !== "string" || body.body.length > 4_096 || !isStringRecord(body.variables)) {
        return json({ error: "body up to 4096 characters and string variables are required" }, 400);
      }
      return json(renderTemplatePreview(body.body, body.variables));
    }

    if (request.method === "POST" && url.pathname === "/api/v1/campaigns/preview/recipients") {
      const body = await parseJson(request);
      const audience = campaignAudience(body);
      const message = campaignMessage(body.message);
      if (!audience || message?.kind !== "template") {
        return json({ error: "a template message and exactly one of contactIds, tagIds, groupIds, segmentIds, or listIds with string IDs are required" }, 400);
      }
      return json(await dependencies.campaigns.previewRecipients(context, { ...audience, message }));
    }

    const dispatchMatch = url.pathname.match(/^\/api\/v1\/campaigns\/([^/]+)\/dispatch$/);
    if (request.method === "POST" && dispatchMatch) {
      const result = await dependencies.campaigns.dispatchCampaign(context, dispatchMatch[1]!);
      return json(result, 202);
    }

    const scheduleMatch = url.pathname.match(/^\/api\/v1\/campaigns\/([^/]+)\/schedule$/);
    if (request.method === "POST" && scheduleMatch) {
      const body = await parseJson(request);
      const scheduledAt = typeof body.scheduledAt === "string" ? new Date(body.scheduledAt) : undefined;
      if (!scheduledAt || !Number.isFinite(scheduledAt.getTime())) {
        return json({ error: "scheduledAt must be a valid ISO timestamp" }, 400);
      }
      await dependencies.campaigns.scheduleCampaign(context, scheduleMatch[1]!, scheduledAt);
      return json({ campaignId: scheduleMatch[1], scheduledAt: scheduledAt.toISOString() }, 202);
    }

    const approvalMatch = url.pathname.match(/^\/api\/v1\/campaigns\/([^/]+)\/approve$/);
    if (request.method === "POST" && approvalMatch) {
      await dependencies.campaigns.approveCampaign(context, approvalMatch[1]!);
      return json({ campaignId: approvalMatch[1], approved: true }, 200);
    }

    const controlMatch = url.pathname.match(/^\/api\/v1\/campaigns\/([^/]+)\/(pause|resume|cancel)$/);
    if (request.method === "POST" && controlMatch) {
      if (controlMatch[2] === "resume") {
        const state = await dependencies.campaigns.resumeCampaign(context, controlMatch[1]!);
        return json({ campaignId: controlMatch[1], state }, 200);
      }
      const targetState = controlMatch[2] === "pause" ? "PAUSED" : "CANCELLED";
      await dependencies.campaigns.transitionCampaign(context, controlMatch[1]!, targetState);
      return json({ campaignId: controlMatch[1], state: targetState }, 200);
    }

    if (request.method === "POST" && url.pathname === "/api/v1/campaigns") {
      const body = await parseJson(request);
      const audience = campaignAudience(body);
      if (typeof body.name !== "string" || typeof body.senderId !== "string" || !audience) {
        return json({ error: "name, senderId, and exactly one of contactIds, tagIds, groupIds, segmentIds, or listIds with string IDs are required" }, 400);
      }
      const message = campaignMessage(body.message);
      if (!message) return json({ error: "message must be text, template, or supported media" }, 400);
      const draft = await dependencies.campaigns.createDraft(context, { name: body.name, senderId: body.senderId, ...audience, message });
      return json(draft, 201);
    }

    if (request.method === "GET" && url.pathname === "/api/v1/senders" && dependencies.senders) {
      return json(await dependencies.senders.listActive(context));
    }

    if (request.method === "GET" && url.pathname === "/api/v1/campaigns" && dependencies.campaignQueries) {
      const state = url.searchParams.get("state");
      return json(await dependencies.campaignQueries.list(context, state === null ? {} : { state }));
    }

    const draftMatch = url.pathname.match(/^\/api\/v1\/campaigns\/([^/]+)$/);
    if (request.method === "GET" && draftMatch && dependencies.campaignQueries) {
      return json(await dependencies.campaignQueries.get(context, draftMatch[1]!));
    }
    if (request.method === "PATCH" && draftMatch) {
      const body = await parseJson(request);
      const audience = campaignAudience(body);
      if (typeof body.name !== "string" || typeof body.senderId !== "string" || !audience) {
        return json({ error: "name, senderId, and exactly one of contactIds, tagIds, groupIds, segmentIds, or listIds with string IDs are required" }, 400);
      }
      const message = campaignMessage(body.message);
      if (!message) return json({ error: "message must be text, template, or supported media" }, 400);
      const draft = await dependencies.campaigns.updateDraft(context, draftMatch[1]!, { name: body.name, senderId: body.senderId, ...audience, message });
      return json(draft, 200);
    }

    if (request.method === "POST" && url.pathname === "/api/v1/contacts") {
      const body = await parseJson(request);
      if (typeof body.phone !== "string") return json({ error: "phone is required" }, 400);
      const contact = await dependencies.contacts.create(context, {
        phone: body.phone,
        ...(typeof body.name === "string" ? { name: body.name } : {}),
      });
      return json(contact, 201);
    }

    return json({ error: "Not found" }, 404);
  } catch (error) {
    if (error instanceof ReplyRefusedError) return json({ error: error.message, code: error.code }, 409);
    if (error instanceof AssignmentChangedError) return json({ error: error.message, code: error.code, assignee: error.assignee }, 409);
    const message = error instanceof Error ? error.message : "Request failed.";
    if (message.startsWith("Authentication")) return json({ error: message }, 401);
    if (message.startsWith("Permission denied")) return json({ error: message }, 403);
    if (message.includes("not found") || message.includes("authorized organization")) return json({ error: message }, 404);
    if (message.includes("Invalid") || message.includes("required") || message.includes("E.164") || message.includes("future")) return json({ error: message }, 400);
    return json({ error: message }, 422);
  }
}

/** Contact panel, labels and internal notes. None of these routes sends anything to WhatsApp. */
async function handleConversationContextRequest(
  request: Request,
  url: URL,
  context: AuthorizationContext,
  service: NonNullable<ApiDependencies["conversationContext"]>,
): Promise<Response | undefined> {
  if (request.method === "GET" && url.pathname === "/api/v1/conversation-labels") return json({ labels: await service.listLabels(context) });
  const [, conversationId, action, tagId] = url.pathname.match(/^\/api\/v1\/conversations\/([^/]+)\/(contact|labels|notes)(?:\/([^/]+))?$/) ?? [];
  if (!conversationId) return undefined;
  if (request.method === "GET" && action === "contact" && !tagId) return json(await service.panel(context, conversationId));
  if (request.method === "POST" && action === "labels" && !tagId) {
    const { name } = await parseJson(request);
    if (typeof name !== "string") return json({ error: "name is required" }, 400);
    return json(await service.addLabel(context, conversationId, name));
  }
  if (request.method === "DELETE" && action === "labels" && tagId) return json(await service.removeLabel(context, conversationId, decodeURIComponent(tagId)));
  if (request.method === "POST" && action === "notes" && !tagId) {
    const { text } = await parseJson(request);
    if (typeof text !== "string") return json({ error: "text is required" }, 400);
    return json(await service.addNote(context, conversationId, text), 201);
  }
  return undefined;
}

async function handleTeamRequest(request: Request, url: URL, context: AuthorizationContext, team: NonNullable<ApiDependencies["team"]>): Promise<Response | undefined> {
  if (request.method === "GET" && url.pathname === "/api/v1/auth/session") return json(await team.describe(context));
  if (request.method === "GET" && url.pathname === "/api/v1/team") return json({ members: await team.list(context) });
  if (request.method === "POST" && url.pathname === "/api/v1/team") {
    const { email, role } = await parseJson(request);
    if (typeof email !== "string" || typeof role !== "string") return json({ error: "email and role are required" }, 400);
    return json(await team.invite(context, { email, role }), 201);
  }
  const [, memberId, action] = url.pathname.match(/^\/api\/v1\/team\/([^/]+)(\/deactivate)?$/) ?? [];
  if (!memberId) return undefined;
  if (request.method === "POST" && action) return json(await team.deactivate(context, memberId));
  if (request.method !== "PATCH" || action) return undefined;
  const { role } = await parseJson(request);
  return typeof role === "string" ? json(await team.changeRole(context, memberId, role)) : json({ error: "role is required" }, 400);
}

function analyticsFilter(url: URL): AnalyticsFilter {
  const campaignId = url.searchParams.get("campaignId") ?? undefined;
  const fromValue = url.searchParams.get("from");
  const toValue = url.searchParams.get("to");
  return {
    ...(campaignId ? { campaignId } : {}),
    ...(fromValue ? { from: new Date(fromValue) } : {}),
    ...(toValue ? { to: new Date(toValue) } : {}),
  };
}

function isMapping(value: unknown): value is { phone: string; name?: string } {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).phone === "string"
    && ((value as Record<string, unknown>).name === undefined || typeof (value as Record<string, unknown>).name === "string");
}

function isTemplateUpdate(value: Record<string, unknown>): value is {
  name: string; language: string; category: TemplateCategory; status: TemplateStatus; variables: string[]; body?: string; parameterFormat?: "POSITIONAL" | "NAMED";
} {
  return typeof value.name === "string"
    && typeof value.language === "string"
    && (value.category === "AUTHENTICATION" || value.category === "MARKETING" || value.category === "UTILITY")
    && (value.status === "APPROVED" || value.status === "PENDING" || value.status === "REJECTED" || value.status === "PAUSED")
    && Array.isArray(value.variables)
    && value.variables.every((item) => typeof item === "string")
    && (value.body === undefined || typeof value.body === "string")
    && (value.parameterFormat === undefined || value.parameterFormat === "POSITIONAL" || value.parameterFormat === "NAMED");
}

function isSegmentCreate(value: Record<string, unknown>): value is {
  name: string; match: "ANY" | "ALL"; tagIds?: string[]; groupIds?: string[]; fieldRules?: SegmentFieldRule[];
} {
  return typeof value.name === "string"
    && (value.match === "ANY" || value.match === "ALL")
    && (value.tagIds === undefined || Array.isArray(value.tagIds) && value.tagIds.every((item) => typeof item === "string"))
    && (value.groupIds === undefined || Array.isArray(value.groupIds) && value.groupIds.every((item) => typeof item === "string"))
    && (value.fieldRules === undefined || Array.isArray(value.fieldRules) && value.fieldRules.every(isSegmentFieldRuleShape));
}

function isSegmentFieldRuleShape(value: unknown): value is SegmentFieldRule {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rule = value as Record<string, unknown>;
  return typeof rule.field === "string" && typeof rule.operator === "string" && typeof rule.value === "string";
}

function participantMapping(value: unknown): ParticipantMapping | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const { phone, name, consent } = value as Record<string, unknown>;
  if (typeof phone !== "string" || ![name, consent].every((column) => column === undefined || typeof column === "string")) return undefined;
  return { phone, ...(typeof name === "string" ? { name } : {}), ...(typeof consent === "string" ? { consent } : {}) };
}

const AUDIENCE_KEYS = ["contactIds", "tagIds", "groupIds", "segmentIds", "listIds"] as const;

/** The single audience selection in a request body, or undefined when it is missing, ambiguous, or malformed. */
function campaignAudience(body: Record<string, unknown>): CampaignAudienceInput | undefined {
  const keys = AUDIENCE_KEYS.filter((key) => Array.isArray(body[key]));
  const ids = keys.length === 1 ? body[keys[0]!] as unknown[] : undefined;
  return ids?.every((id) => typeof id === "string") ? { [keys[0]!]: ids } : undefined;
}

function isTemplateVariable(value: unknown): value is TemplateVariable {
  if (typeof value === "string") return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { field, column, fallback } = value as Record<string, unknown>;
  return (field === "name" || (field === "column" && typeof column === "string")) && (fallback === undefined || typeof fallback === "string");
}

function campaignMessage(value: unknown): CampaignMessage | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const message = value as Record<string, unknown>;
  if (message.kind === "text" && typeof message.body === "string") {
    return { kind: "text", body: message.body };
  }
  if (
    message.kind === "template"
    && typeof message.templateId === "string"
    && typeof message.language === "string"
    && message.variables !== null
    && typeof message.variables === "object"
    && !Array.isArray(message.variables)
    && Object.values(message.variables).every(isTemplateVariable)
  ) {
    return {
      kind: "template",
      templateId: message.templateId,
      language: message.language,
      variables: message.variables as Record<string, TemplateVariable>,
    };
  }
  if (
    message.kind === "media"
    && (message.mediaType === "image" || message.mediaType === "document" || message.mediaType === "video")
    && typeof message.url === "string"
    && (message.caption === undefined || typeof message.caption === "string")
    && (message.fileName === undefined || typeof message.fileName === "string")
  ) {
    return {
      kind: "media",
      mediaType: message.mediaType,
      url: message.url,
      ...(typeof message.caption === "string" ? { caption: message.caption } : {}),
      ...(typeof message.fileName === "string" ? { fileName: message.fileName } : {}),
    };
  }
  return undefined;
}

/** Text, or a template whose values are all fixed text. */
function isMemberIdOrNull(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function replyMessage(value: unknown): ReplyMessage | undefined {
  const message = campaignMessage(value);
  if (message?.kind === "text") return message;
  if (message?.kind !== "template" || !isStringRecord(message.variables)) return undefined;
  return { kind: "template", templateId: message.templateId, language: message.language, variables: message.variables };
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return value !== null
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.values(value).every((item) => typeof item === "string");
}

function decodeBase64(value: string): Uint8Array {
  if (value.length > 7_000_000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error("Invalid base64 import content.");
  return new Uint8Array(Buffer.from(value, "base64"));
}

function paginationValue(url: URL, name: string, fallback: number): number {
  const raw = url.searchParams.get(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new Error(`Invalid ${name}.`);
  return value;
}
