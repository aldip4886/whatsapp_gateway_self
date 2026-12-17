# Spec: Ad Attribution and Order Integrations

Phase: 3, after the shared inbox. Ad attribution was added in PRD v1.2.0.

**Status: deferred on 2026-12-17.** The owner does not sell online, so nothing in this spec is scheduled. The order integration was dropped; participant files are covered by `campaign-delivery-completion.md`.

## Problem Statement

A business that advertises with click-to-WhatsApp ads can see which ad starts chats, but not which ad produces buyers. Orders live in separate store tools, so staff switch applications to connect an order with its conversation.

## Solution

Record the ad that started a conversation, let a sale be recorded on that conversation, report the sale back to Meta, and show results per ad. Accept orders from external tools through one signed, generic endpoint.

## User Stories

1. As a marketer, I want to know which ad started a conversation.
2. As an agent, I want to record a sale with its value in the conversation.
3. As a marketer, I want sales reported to Meta, so that ads are optimized for buyers.
4. As a marketer, I want chats, sales and revenue per ad, so that I fund the ads that sell.
5. As an agent, I want a customer's orders beside the conversation.
6. As an integrator, I want one documented endpoint for orders from any store tool.

## Implementation Decisions

- Read the `referral` object on inbound messages: source ID, type, URL, headline and `ctwa_clid`. Raw Meta payloads stay inside the provider adapter. Unknown or missing fields are tolerated.
- Each referral is a separate touch. A sale is attributed to the latest touch before it.
- A sale has an amount, a currency, a time and a source (agent or order integration), and can be voided. Amounts are stored as decimals, never floating point.
- Sales are reported through Meta's Conversions API for Business Messaging: `action_source: business_messaging`, `messaging_channel: whatsapp`, and `user_data` with the WABA ID and `ctwa_clid`, as a `Purchase` event to the dataset linked to the WABA.
- Only sales with a `ctwa_clid` are reported. Matching through hashed customer data is out of scope until a privacy review approves it.
- Meta does not deduplicate these events, so the gateway must: one durable job per sale and a stored outcome. An attempt with an unknown result is not resent automatically.
- The owner approved sharing conversion data with Meta on 2026-12-17. Reporting is off by default; an administrator enables it only after the privacy notice is published and the privacy review is complete.
- Orders arrive at `POST /api/v1/integrations/orders`, signed per integration, with a timestamp and an external order ID for replay and duplicate protection. Vendor-specific connectors are added on demand.
- An order never creates marketing consent.

## Testing Decisions

- Test referral parsing with Meta sample payloads, attribution order, sale void, reporting idempotency and unknown outcomes with a fake provider.
- Test signature, replay and duplicate handling for orders.

## Out of Scope

- Creating or managing ads, reading ad spend, website pixels, and Google Tag Manager.
- Dedicated connectors for individual store products, and email channels.

## Open Questions

- Wording of the privacy notice and outcome of the privacy review.
- Maximum event age Meta accepts for `ctwa_clid` events; not confirmed in the documentation read on 2026-12-17.
- Whether order integration is ever needed.

## References

- https://developers.facebook.com/docs/marketing-api/conversions-api/business-messaging/
- https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages
