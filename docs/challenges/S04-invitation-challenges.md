# S04 · Invitation challenges

**Status:** proposed follow-on; depends on S01 and the S02 authentication flow.

## Scope

Add expiring, recipient-bound proof for platform and consumer-owned workspace invitations. The identity service can prove that the intended recipient controls the invited mailbox and that the app backend initiated the challenge. It does not store workspace roles or membership.

Each user account belongs to one app. A recipient who accepts an invitation in another app registers or signs into a separate account for that app. Consuming apps continue to own inviter authorization, workspace access, roles, and membership state.

The identity service issues proof only. The consuming app builds any invitation link and chooses its delivery method; no SMTP, SMS, link builder, or delivery callback is added here. Postman can use the proof returned by issue directly.

## API contract

All calls use the active app credential for the app in X-App-Id. No operation scopes or app policies are used.

| Route | Request | Result |
| --- | --- | --- |
| POST /v1/challenges/platform-invitation | recipient email, opaque consumer reference, display data | 202 with proof metadata |
| POST /v1/challenges/workspace-invitation | recipient email, opaque consumer invitation ID, display data | 202 with proof metadata |
| POST /v1/challenges/{purpose}/{challengeId}/verify | proof | 200 with one-use action token |
| Consumer acceptance route | invitation ID, challenge ID, action token | Idempotent consumer membership update |

The proof binds the app, purpose, recipient, and opaque reference. Display values such as inviter name, workspace label, or role label cannot identify the recipient or authorize membership.

## Business rules

- Before issue, the consuming backend checks inviter permission, recipient, membership limit, and pending invitation state. It creates its own pending invitation record.
- The consumer's acceptance route verifies the exact recipient and invitation reference, then rechecks the invitation is pending and unexpired.
- The consumer applies membership idempotently using a unique invitation reference. A replayed, revoked, replaced, expired, wrong-recipient, or foreign-app challenge cannot accept the invitation.
- An invitation for a new app account follows normal registration and email verification. An existing app-local account signs in after proving mailbox ownership. A user in another app is a separate account, not a missing grant.
- Invitation acceptance does not restore a deleted account, change the account email, bypass bans, or create a session unless the normal app sign-in flow completes.
- Proof consumption and the consumer's database commit are not atomic. If the result is uncertain, check the consumer invitation state; issue fresh proof only if it is still pending.

## ERD

Consumer records remain outside this service.

~~~mermaid
erDiagram
  APPLICATION ||--o{ USER : owns
  CONSUMER_APP ||--o{ INVITATION : stores
  INVITATION ||--o| MEMBERSHIP : accepts
  USER {
    text id PK
    uuid application_id FK
    citext email
  }
  INVITATION {
    uuid id PK
    citext recipient_email
    text workspace_reference
    text role_reference
    text status
    timestamptz expires_at
    timestamptz accepted_at
  }
  MEMBERSHIP {
    uuid id PK
    uuid invitation_id FK
    text local_user_reference
    text workspace_reference
    text role_reference
  }
~~~

## Constraints and migration

Add invitation purposes to the typed challenge registry. The service reuses the S01 OTP table for OTP proof and process memory for token proof; do not add a generic challenge catalog. Consumer storage should use a unique invitation ID, pending recipient/expiry index, and a uniqueness rule that prevents duplicate membership transitions.

## Postman walkthrough

Use an app credential, test inviter session, and consumer invitation fixture. No delivery receiver is needed for API testing.

1. Create a pending consumer invitation after checking inviter rights. Issue proof bound to its opaque ID.
2. Confirm the issue response recipient and proof; verify the proof and attempt apply with another app key or reference.
3. Simulate link opening with GET in the consumer app and confirm it does not consume proof. Submit explicit POST acceptance.
4. Retry acceptance and confirm only one membership record exists.
5. Test expired/revoked invitation, wrong recipient, unauthorized inviter, and a recipient who needs a new app-local account.

## References

[S01 identity challenges](./S01-identity-challenges.md) · [S02 authentication challenges](./S02-authentication-challenges.md) · [Registration API](../api/01-registration.md)
