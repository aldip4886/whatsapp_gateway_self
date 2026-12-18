# Spec: Shared Inbox and Auto-Reply

Phase: 2 (PRD sections 4.6 and 4.7). Start after the MVP release gate, except opt-out handling, which supports the MVP consent rules.

## Problem Statement

The gateway sends messages but cannot hold a conversation. Inbound messages are only counted as replies to a campaign message; their text is not shown to anyone, and messages that are not replies are ignored. Customers who answer a campaign get no response, nobody owns the conversation, and a customer who writes "STOP" is not opted out.

## Solution

Store inbound and outbound messages as conversations, give team members their own accounts, and provide one inbox where each conversation has an owner, labels and notes. Answer common questions and out-of-hours messages automatically.

## User Stories

1. As a customer, I want a request to stop messages to take effect at once.
2. As an agent, I want all conversations in one inbox, so that no phone is passed around.
3. As an agent, I want the full history, labels and notes, so that I can continue a colleague's conversation.
4. As an agent, I want to know whether I may still reply freely or need a template.
5. As a supervisor, I want every conversation to have an owner, so that none is forgotten.
6. As an administrator, I want each team member to have their own account and role.
7. As an administrator, I want keyword replies and out-of-hours replies, so that customers are answered immediately.
8. As a customer, I want a person when the automatic reply does not help.

## Implementation Decisions

- One conversation per contact and sender. Inbound messages are stored once per provider message ID and processed asynchronously by the existing webhook worker.
- An inbound message from an unknown number creates a contact but does **not** create marketing consent.
- Meta may omit the phone number (`wa_id`) and send only a business-scoped user ID. Identity handling must accept either and never drop such a message.
- Free-form replies are allowed for 24 hours after the customer's latest inbound message. The server enforces this; outside the window only an approved template can be sent.
- Replies are sent through a durable queue with an idempotency key, like campaign messages. A direct reply to a customer inside the window does not require marketing consent. Campaigns always do.
- Opt-out comes from exact keywords (default `STOP`, `BERHENTI`, `UNSUBSCRIBE`) and from Meta's `user_preferences` webhook (`stop`). It records an `OPTED_OUT` consent with its source. Keywords never opt a contact back in; `resume` from Meta is recorded for review only.
- Conversation labels reuse contact tags (no separate label model), so a label also affects tag-based audiences. Internal notes are stored apart from replies and cannot be sent to the customer.
- Opt-out handling runs before auto-reply.
- Auto-reply is rule based: ordered keyword rules, one out-of-hours message and an optional fallback. It sends at most one automatic reply per inbound message, limits repeats per conversation, and stays silent once an agent has replied or been assigned.
- Team members sign in with Google; access and roles come from an administrator's invitation (ADR 0004).
- New permissions `conversation:read`, `conversation:write` and `conversation:assign`, and an `AGENT` role. Agents see the organization's conversations but not campaigns or settings.
- Message text is personal data: it is never logged, and its retention period is configurable.
- The page refreshes by polling first; a push channel is added only if polling proves insufficient.

## Testing Decisions

- Test at the webhook-processing and conversation application seams with a fake provider and clock: duplicates, out-of-order delivery, window boundaries, opt-out precedence, reply loops, and assignment races.
- Test that every conversation route enforces organization and role.

## Out of Scope

- Ticketing, SLA reports, round-robin assignment, visual workflow builder, and AI replies or summaries.
- Multiple active senders. The data model keeps the sender on each conversation so one inbox can serve several numbers later.
- WhatsApp groups and unofficial connections.

## Open Questions

- Message retention period (legal review).
