# S04 · Invitation challenges

**Status:** Proposed specification  
**Purpose:** Issue expiring, recipient-bound links for platform access and consumer-owned organization/workspace invitations.  
**Dependencies:** S01 challenge registry, S02 existing-identity authentication, scoped app credentials, consumer invitation records.

## Current behavior and target

The service has global identities and unique per-app access grants. It has no organization, workspace, role, or membership tables. Registration creates an identity and first app grant. Keep membership and role rules in each consuming backend.

The service issues proof that a trusted app backend initiated an invitation and that the intended recipient controls the invited mailbox. For a workspace invite, bind proof to the app, recipient, and opaque consumer invitation ID. The consumer owns inviter permission checks, organization, business, workspace, outlet, role, and membership mutation.

## Configuration

Require an active inviter session and the app-issued credential scoped to **users:invite**. Before issue, the consuming backend checks inviter authorization, membership limits, recipient, and pending invitation state, then creates its own pending invitation. App JSON enables invitation purposes and allowlists callback origins. Validate the app-owned invite URL against this allowlist. Variables such as inviterName, inviterEmail, organizationName, role, appName, and expiration text are display-only. They never grant membership or identify the recipient.

## API contract

| POST route | Request | Response |
| --- | --- | --- |
| /v1/challenges/platform-invitation | recipientEmail, opaque inviteReference, callbackKey, display variables | Opaque 202 metadata |
| /v1/challenges/workspace-invitation | recipientEmail, opaque invitation ID, approved inviteLink, display variables | Opaque 202 metadata |
| /v1/challenges/{purpose}/{challengeId}/complete | proof and matching invitation reference | 200 acceptance proof result |

Issuance validates email syntax, method, reference length, configured URL, and display-variable size. Return 400 for malformed input, 401 for invalid app authentication, 403 for missing scope/session, 409 for a visible duplicate reference conflict, 429 with Retry-After when throttled, and 503 when proof storage is unavailable. Use generic completion errors for wrong, expired, replayed, or recipient-mismatched proof. The service never exposes a public proof-inspection route.
Send proof only through the authenticated S01 callback. The consumer sends the message. Append the service challenge ID and token to the approved app-owned link. GET opens a confirmation page and never consumes proof. The app backend redeems with explicit POST.

## Business rules

The challenge binds app, purpose, recipient digest, opaque invitation reference, and expiry. Any mismatch fails. At acceptance, the consumer rechecks its invitation is pending and unexpired, binds the authenticated/mailbox-proven user to the invited address, and writes membership idempotently using a unique invitation reference. Revoked, replaced, accepted, expired, wrong-recipient, and foreign-app invitations cannot be accepted.

A platform invite for a new user uses the normal registration validation and transaction to create identity and first grant. An existing identity without this app grant must prove mailbox ownership, then receives only the missing grant. Preserve existing credentials and factors. Do not create a duplicate identity, reactivate a deleted/revoked grant, bypass a ban, or sign the user in. Normal restoration and account recovery remain separate.

Redis proof consumption and consumer database commit are not atomic. If completion outcome is unclear, check the durable invitation state and issue a new challenge if still pending. Never restore consumed proof. Consumer acceptance is idempotent by invitation ID.

## ERD

Consumer-side records below are illustrative and remain outside the identity service.

~~~mermaid
erDiagram
  IDENTITY_USERS ||--o{ USER_APPLICATION_ACCESS : has
  APPLICATIONS ||--o{ USER_APPLICATION_ACCESS : grants
  CONSUMER_APPLICATION ||--o{ INVITATIONS : owns
  INVITATIONS ||--o| MEMBERSHIPS : accepts
  IDENTITY_USERS {
    text id PK
    citext email UK
    timestamptz deleted_at
  }
  USER_APPLICATION_ACCESS {
    uuid id PK
    text user_id FK
    uuid application_id FK
    text status
    text grant_source
    text revocation_reason
  }
  INVITATIONS {
    uuid id PK
    text recipient_email
    text organization_reference
    text workspace_reference
    text role_reference
    text status
    timestamptz expires_at
    timestamptz accepted_at
  }
  MEMBERSHIPS {
    uuid id PK
    uuid invitation_id FK
    text consumer_user_reference
    text workspace_reference
    text role_reference
  }
~~~

## Constraints and migration

Add no organization or membership tables to the identity service. Reuse unique user/app grant constraint. Add invited grant source only through a forward migration if its current constraint requires it. Consumer storage should use an invitation primary key, unique membership transition by invitation ID, recipient/expiry index for pending invitations, and FKs to consumer workspace and role records as applicable. Ephemeral challenge records remain in Redis or memory only. No SQL challenge catalog is introduced.

## Postman walkthrough

Use a bootstrapped app, scoped credential, test inviter session, consumer invitation fixture, and loopback callback capture receiver.

1. Create a pending consumer invitation after the backend checks inviter rights. Issue challenge bound to its opaque ID.
2. Inspect callback and confirm challenge ID, token, recipient, expiry, and stable delivery ID. Confirm display values do not affect auth.
3. Try wrong recipient, invitation ID, app, disallowed origin, expired/revoked invitation, and unauthorized inviter.
4. Open link by GET and confirm no acceptance. Complete by POST and verify one membership row, then retry and verify idempotency.
5. Test platform invite for new and existing identities. Confirm the existing account keeps its credentials and gets one app grant only.

## References

[Registration API](../api/01-registration.md) · [Events and webhook subscriptions](../api/07-events-and-webhooks.md) · [Challenge ownership proposal](../challenges.md)







