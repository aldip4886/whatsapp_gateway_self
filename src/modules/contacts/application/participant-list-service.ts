import { requirePermission, type AuthorizationContext } from "../../../platform/auth/rbac.js";
import type { AuditWriter } from "../../../platform/audit.js";
import { decodeContactImport, type ContactImportFile } from "../domain/import-file.js";
import { guessMapping, readParticipants, type Participant, type ParticipantMapping, type ParticipantRow } from "../domain/participant-list.js";

const MAX_PREVIEW_ROWS = 200;
const MAX_NAME_LENGTH = 100;
const CONSENT_SCOPE = "participant-list";

export type ConsentStatus = "OPTED_IN" | "OPTED_OUT";

export type ParticipantListSummary = { id: string; name: string; columns: readonly string[]; participantCount: number; createdAt: Date };

export type NewParticipantList = {
  organizationId: string;
  name: string;
  columns: readonly string[];
  participants: readonly Participant[];
  /** Where to record the consent that participants state; absent without a consent column. */
  consent?: { senderId: string; source: string; scope: string };
};

export interface ParticipantListRepository {
  /** The latest consent per phone number; numbers without any are absent. */
  consentByPhone(organizationId: string, senderId: string, phones: readonly string[]): Promise<ReadonlyMap<string, ConsentStatus>>;
  /** Creates missing contacts and records stated consent only for contacts without any consent history. */
  create(input: NewParticipantList): Promise<{ id: string; consentsRecorded: number }>;
  list(organizationId: string): Promise<readonly ParticipantListSummary[]>;
  remove(organizationId: string, listId: string): Promise<boolean>;
}

/** `contactable` says whether a campaign would reach this participant. */
export type ParticipantPreviewRow = ParticipantRow & { contactable?: "YES" | "NO_CONSENT" | "OPTED_OUT" };

export type ParticipantCounts = {
  total: number;
  valid: number;
  duplicate: number;
  refused: number;
  invalid: number;
  adjusted: number;
  withConsent: number;
  withoutConsent: number;
  optedOut: number;
};

export type ParticipantListPreview = {
  headers: readonly string[];
  /** Null when no phone column was chosen or recognized. */
  mapping: ParticipantMapping | null;
  columns: readonly string[];
  counts: ParticipantCounts | null;
  /** Rows needing attention first, at most 200. */
  rows: readonly ParticipantPreviewRow[];
};

const ATTENTION_ORDER = { INVALID: 0, REFUSED: 1, DUPLICATE: 2, VALID: 4 } as const;
const ADJUSTED_PHONE_ORDER = 3;

function attentionRank(row: ParticipantRow): number {
  return row.status === "VALID" && row.adjusted ? ADJUSTED_PHONE_ORDER : ATTENTION_ORDER[row.status];
}

export class ParticipantListService {
  constructor(
    private readonly repository: ParticipantListRepository,
    private readonly audit: AuditWriter,
    private readonly activeSenderId?: string,
  ) {}

  /** Reads the file without storing anything. */
  async preview(context: AuthorizationContext, file: ContactImportFile, chosen?: ParticipantMapping): Promise<ParticipantListPreview> {
    requirePermission(context, "contact:write");
    const records = await decodeContactImport(file);
    if (records.length === 0) throw new Error("The file has no participants.");
    const headers = Object.keys(records[0]!);
    const mapping = chosen ?? guessMapping(headers);
    if (!mapping) return { headers, mapping: null, columns: [], counts: null, rows: [] };

    const { columns, rows: parsed } = readParticipants(records, mapping);
    const rows = await this.withContactability(context.organizationId, parsed);
    return {
      headers,
      mapping,
      columns,
      counts: countRows(rows),
      rows: [...rows].sort((left, right) => attentionRank(left) - attentionRank(right) || left.rowNumber - right.rowNumber).slice(0, MAX_PREVIEW_ROWS),
    };
  }

  async create(
    context: AuthorizationContext,
    input: { name: string; file: ContactImportFile; mapping: ParticipantMapping },
  ): Promise<{ id: string; name: string; participantCount: number; consentsRecorded: number }> {
    requirePermission(context, "contact:write");
    const name = input.name.trim();
    if (!name || name.length > MAX_NAME_LENGTH) throw new Error(`Participant list name must be between 1 and ${MAX_NAME_LENGTH} characters.`);
    if (input.mapping.consent && !this.activeSenderId) throw new Error("An active WhatsApp sender is required to record consent.");
    const { columns, rows } = readParticipants(await decodeContactImport(input.file), input.mapping);
    const participants = rows.flatMap((row): Participant[] => row.status === "VALID"
      ? [{ phoneE164: row.phoneE164, ...(row.name ? { name: row.name } : {}), values: row.values, statesConsent: row.statesConsent }]
      : []);
    if (participants.length === 0) throw new Error("The file has no valid participants.");

    const created = await this.repository.create({
      organizationId: context.organizationId,
      name,
      columns,
      participants,
      ...(input.mapping.consent && this.activeSenderId
        ? { consent: { senderId: this.activeSenderId, source: `Daftar peserta: ${name}`, scope: CONSENT_SCOPE } }
        : {}),
    });
    await this.audit.record({
      organizationId: context.organizationId,
      type: "participant-list.created",
      payload: {
        participantListId: created.id,
        createdBy: context.userId,
        rowCount: rows.length,
        participantCount: participants.length,
        consentsRecorded: created.consentsRecorded,
      },
    });
    return { id: created.id, name, participantCount: participants.length, consentsRecorded: created.consentsRecorded };
  }

  async list(context: AuthorizationContext): Promise<readonly ParticipantListSummary[]> {
    requirePermission(context, "contact:read");
    return this.repository.list(context.organizationId);
  }

  /** Campaigns keep their own copy of recipients and values, so they are unaffected. */
  async remove(context: AuthorizationContext, listId: string): Promise<void> {
    requirePermission(context, "contact:write");
    if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(listId) || !(await this.repository.remove(context.organizationId, listId))) {
      throw new Error("Participant list was not found in the authorized organization.");
    }
    await this.audit.record({
      organizationId: context.organizationId,
      type: "participant-list.deleted",
      payload: { participantListId: listId, deletedBy: context.userId },
    });
  }

  private async withContactability(organizationId: string, rows: readonly ParticipantRow[]): Promise<readonly ParticipantPreviewRow[]> {
    const phones = rows.flatMap((row) => row.status === "VALID" ? [row.phoneE164] : []);
    const consents = this.activeSenderId
      ? await this.repository.consentByPhone(organizationId, this.activeSenderId, phones)
      : new Map<string, ConsentStatus>();
    return rows.map((row): ParticipantPreviewRow => {
      if (row.status !== "VALID") return row;
      const latest = consents.get(row.phoneE164);
      if (latest === "OPTED_OUT") return { ...row, contactable: "OPTED_OUT" };
      return { ...row, contactable: latest === "OPTED_IN" || row.statesConsent ? "YES" : "NO_CONSENT" };
    });
  }
}

function countRows(rows: readonly ParticipantPreviewRow[]): ParticipantCounts {
  const count = (matches: (row: ParticipantPreviewRow) => boolean): number => rows.filter(matches).length;
  return {
    total: rows.length,
    valid: count((row) => row.status === "VALID"),
    duplicate: count((row) => row.status === "DUPLICATE"),
    refused: count((row) => row.status === "REFUSED"),
    invalid: count((row) => row.status === "INVALID"),
    adjusted: count((row) => row.status === "VALID" && row.adjusted),
    withConsent: count((row) => row.contactable === "YES"),
    withoutConsent: count((row) => row.contactable === "NO_CONSENT"),
    optedOut: count((row) => row.contactable === "OPTED_OUT"),
  };
}
