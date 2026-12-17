# ADR 0004: Team members sign in with Google

## Status

Accepted on 2026-12-17.

## Context

The shared inbox needs an owner for each conversation, but a user is currently only an ID on a session created by the development seed. Team members need accounts, a sign-in and a role. Storing passwords would add reset, breach and second-factor duties to the gateway.

## Decision

Team members sign in with Google through OpenID Connect (authorization code flow with PKCE, `state` and `nonce`). The gateway stores no passwords.

Google proves identity only. Access comes from the gateway: an administrator invites an email address and assigns a role, and a Google account without an invitation is refused. The first sign-in requires a verified email that matches the invitation and links the member to Google's stable `sub` identifier; later sign-ins match on `sub`, not email.

After sign-in the gateway issues its own `wgw_session` through the existing session store, so request authentication and RBAC do not change. The first administrator is created by an operator command, not by being first to sign in.

## Consequences

- Every team member needs a Google account, and sign-in depends on Google being reachable. Existing sessions continue until they expire.
- Disabling a Google account does not end a gateway session; an administrator must deactivate the member, which revokes their sessions.
- Each environment needs a Google OAuth client, its secret and a fixed redirect URL. Changing tunnel addresses are unsuitable; local development can use `localhost`.
- API keys for machine clients and the localhost-only `/dev-login` are unaffected.
- Another OpenID Connect provider can be added later without changing sessions or roles.
