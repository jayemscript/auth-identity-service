# S04 · Invitation challenge

## Scope

The invitation challenge proves that a recipient controls the email address named by one invitation for one registered app. It is a generic identity proof that can be used before registration or after an existing account signs in.

The identity service does not create or send invitations, deliver email or SMS, build links, create accounts, accept invitations, or manage merchants, outlets, workspaces, organizations, groups, roles, or memberships. Those records and decisions stay in the consuming app.

For example, The Meal Guides can keep an invitation containing the recipient email, merchant, selected outlets, assigned role, inviter, status, and expiry. The identity service receives only its stable opaque invitation ID and the recipient email. After verification and normal app registration or sign-in, The Meal Guides checks the pending invitation and applies access to its own data.

## REST contract

Both requests require the active app credential in `X-API-Key` and the matching app slug in `X-App-Id`. Neither requires a user session. The shared service key is rejected. Use the same app credential for issue and verify.

| Step | Endpoint | Request | Result |
| --- | --- | --- | --- |
| Issue | `POST /v1/challenges/invitation` | `{ "invitationId": "…", "email": "…" }` | `202` with `challengeId`, `method`, `expiresAt`, `proof`, and `recipientEmail` |
| Verify | `POST /v1/challenges/invitation/:challengeId/verify` | `{ "invitationId": "…", "proof": "…" }` | `200` with `invitationId`, `recipientEmail`, and `verifiedAt` |

Issue example:

~~~json
{
  "invitationId": "invite_merchant_01",
  "email": "sam@example.com"
}
~~~

The service normalizes the email and returns an opaque token proof valid for 15 minutes. Send the proof through the consuming app's chosen delivery method. It is returned only to the authenticated app backend. Both responses use the existing envelope and `Cache-Control: no-store`.

Verify example:

~~~json
{
  "invitationId": "invite_merchant_01",
  "proof": "replace-with-proof-from-issue"
}
~~~

Successful verification consumes the proof and returns:

~~~json
{
  "message": "Invitation recipient verified.",
  "data": {
    "invitationId": "invite_merchant_01",
    "recipientEmail": "sam@example.com",
    "verifiedAt": "<ISO date-time>"
  }
}
~~~

This is the final identity service call for the invitation proof. No action token or apply endpoint is used.

## Rules and failure handling

- Bind each proof to the registered app, exact invitation ID, and normalized email address.
- Limit proofs to five failed attempts. Invalid, expired, exhausted, consumed, wrong-app, or wrong-invitation proofs return `400`.
- Limit issue requests to five per minute per app and normalized recipient email. Return `429` with `Retry-After` when throttled.
- Reissuing for the same app and invitation ID invalidates only that invitation's earlier proof. Separate invitation IDs for the same recipient remain independent.
- Token proofs live as digests in bounded process memory. Issue and verify on the same service instance. After expiry or restart, the app may issue a fresh proof if its invitation remains pending.
- Return `400` for malformed invitation IDs or email addresses, `401` for missing or invalid app credentials, `403` when a credential is not allowed to perform app operations, `429` for throttling, and `503` when challenge configuration or memory is unavailable.
- The consuming app checks that its invitation is still pending before issuing and again before granting access. It verifies the returned email matches the signed-in or newly registered account in that app. Membership updates and duplicate prevention remain app responsibilities.

## Flow

~~~mermaid
sequenceDiagram
    participant A as App backend
    participant I as Identity service
    participant U as Invitee
    A->>A: Create and authorize app-owned invitation
    A->>I: Issue proof for app, invitation ID, and email
    I-->>A: challengeId, proof, expiry
    A->>U: Deliver its invitation link or code
    U->>A: Open invitation and provide proof
    A->>I: Verify invitation ID and proof
    I-->>A: Verified invitation ID and recipient email
    A-->>U: Continue registration or sign-in
    A->>A: Recheck pending invite, match account email, apply app-owned access
~~~

An existing app account signs in and continues with the same account. A new user completes the app's normal registration and email verification. Accounts remain independent across registered apps.

## Storage and migration

No invitation or membership tables are added to the identity service. The challenge uses the existing token-proof store and `CHALLENGE_SECRET`; no database migration is required. The consuming app owns any invitation table, expiry, authorization checks, membership transaction, and idempotency constraints.

## Postman walkthrough

Use an existing app slug and active app credential. No email provider or callback receiver is needed to exercise the identity service API. Use a unique invitation ID for each run.

1. Send `POST /v1/challenges/invitation` with the invitation ID and recipient email. Save `challengeId`, `proof`, and `invitationId` from the `202` response.
2. Send `POST /v1/challenges/invitation/{challengeId}/verify` with the same invitation ID and returned proof. Confirm that the `200` response returns that ID, the normalized email, and `verifiedAt`.
3. Retry verify and confirm the consumed proof is rejected. Try another app credential or invitation ID, wait for expiry, and issue separate invitations to the same email to check their independent tokens.
4. Repeat issue and verify with both an email that has no account in this app and an existing account's email. Both proofs verify the same way because the identity service does not look up accounts for invitations.

## References

[Challenge API overview](../challenges.md) · [S01 identity challenges](./S01-identity-challenges.md) · [S02 authentication challenges](./S02-authentication-challenges.md)
