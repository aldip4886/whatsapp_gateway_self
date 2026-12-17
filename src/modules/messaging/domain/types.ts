export type OutboundMessage =
  | {
      kind: "text";
      body: string;
    }
  | {
      kind: "template";
      templateId: string;
      language: string;
      variables: Readonly<Record<string, string>>;
      /** Set from the catalog at authoring time; absent means POSITIONAL. */
      parameterFormat?: "POSITIONAL" | "NAMED";
    }
  | {
      kind: "media";
      mediaType: "image" | "document" | "video";
      url: string;
      caption?: string;
      fileName?: string;
    };

export type DispatchRecipient = {
  recipientSnapshotId: string;
  recipientId: string;
  phoneE164: string;
  /** This recipient's own template values, added to the shared message. */
  variables?: Readonly<Record<string, string>>;
};

export type DispatchCommand = {
  campaignId: string;
  organizationId: string;
  senderId: string;
  approvalThreshold: number;
  approved: boolean;
  message: OutboundMessage;
  recipients: readonly DispatchRecipient[];
};

export type DispatchJob = {
  campaignId: string;
  organizationId: string;
  senderId: string;
  recipientSnapshotId: string;
  recipientId: string;
  phoneE164: string;
  message: OutboundMessage;
  idempotencyKey: string;
};

export type DispatchResult = {
  campaignId: string;
  queued: number;
  suppressed: number;
};

export type AuditEvent = {
  type: "campaign.dispatch.queued";
  organizationId: string;
  campaignId: string;
  queued: number;
  suppressed: number;
};
