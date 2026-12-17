import type { OutboundMessage } from "../../messaging/domain/types.js";
import { variableSlot } from "../../templates/domain/template-variables.js";

/** Filled from each contact when the recipient snapshot is created. */
export type ContactFieldVariable =
  | { field: "name"; fallback?: string }
  /** A column of the participant list used as the audience. */
  | { field: "column"; column: string; fallback?: string };

export type TemplateVariable = string | ContactFieldVariable;

type OutboundTemplate = Extract<OutboundMessage, { kind: "template" }>;

/** A message as authored: template variables may still refer to contact fields. */
export type CampaignMessage =
  | Exclude<OutboundMessage, OutboundTemplate>
  | (Omit<OutboundTemplate, "variables"> & { variables: Readonly<Record<string, TemplateVariable>> });

export type PersonalizationSource = {
  name?: string | null | undefined;
  /** Column values from a participant list. */
  values?: Readonly<Record<string, string>>;
};

export type PersonalizedVariables = {
  /** Resolved values of the contact-field variables only. */
  variables: Record<string, string>;
  /** Variables with neither a contact value nor a fallback. */
  missing: readonly string[];
};

/** Meta rejects template parameters with line breaks, tabs, or long runs of spaces. */
function tidy(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function contactFieldEntries(message: CampaignMessage): ReadonlyArray<readonly [string, ContactFieldVariable]> {
  if (message.kind !== "template") return [];
  return Object.entries(message.variables).flatMap(([key, value]) => typeof value === "string" ? [] : [[key, value] as const]);
}

export function contactFieldKeys(message: CampaignMessage): readonly string[] {
  return contactFieldEntries(message).map(([key]) => key);
}

/** Participant list columns the message uses. */
export function listColumns(message: CampaignMessage): readonly string[] {
  return [...new Set(contactFieldEntries(message).flatMap(([, variable]) => variable.field === "column" ? [variable.column] : []))];
}

function sourceValue(variable: ContactFieldVariable, contact: PersonalizationSource): string | null | undefined {
  if (variable.field === "name") return contact.name;
  return contact.values && Object.hasOwn(contact.values, variable.column) ? contact.values[variable.column] : undefined;
}

export function assertVariablesValid(message: CampaignMessage): void {
  for (const [key, variable] of contactFieldEntries(message)) {
    const { component } = variableSlot(key);
    if (component !== "body" && component !== "header") {
      throw new Error(`Template variable ${key} cannot use a contact field; only body and header text can.`);
    }
    if (variable.fallback !== undefined && !tidy(variable.fallback)) throw new Error(`The fallback for template variable ${key} cannot be blank.`);
  }
}

export function personalize(message: CampaignMessage, contact: PersonalizationSource): PersonalizedVariables {
  const resolved = contactFieldEntries(message).map(([key, variable]) => [key, tidy(sourceValue(variable, contact)) || tidy(variable.fallback)] as const);
  return {
    variables: Object.fromEntries(resolved.filter(([, value]) => value)),
    missing: resolved.filter(([, value]) => !value).map(([key]) => key),
  };
}

/** The part of the message every recipient shares; contact-field variables are left out. */
export function fixedMessage(message: CampaignMessage): OutboundMessage {
  if (message.kind !== "template") return message;
  return {
    ...message,
    variables: Object.fromEntries(Object.entries(message.variables).filter((entry): entry is [string, string] => typeof entry[1] === "string")),
  };
}
