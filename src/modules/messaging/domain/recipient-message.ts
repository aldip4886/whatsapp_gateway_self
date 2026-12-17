import type { OutboundMessage } from "./types.js";

/** Adds one recipient's resolved values to the shared message. */
export function messageForRecipient(message: OutboundMessage, variables: Readonly<Record<string, string>> | undefined): OutboundMessage {
  return message.kind === "template" && variables ? { ...message, variables: { ...message.variables, ...variables } } : message;
}
