export type PlatformAuditEvent = {
  organizationId: string;
  type: string;
  payload: Record<string, unknown>;
};

export interface AuditWriter {
  record(event: PlatformAuditEvent): Promise<void>;
}
