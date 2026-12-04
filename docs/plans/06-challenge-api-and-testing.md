# Challenge API, rollout, and test plan

**Status: proposed design for review.** The endpoints below are planned contracts; writing this document does not add them to the service.

## Shared API contract

All challenge calls are made directly to the headless service. They do not require a BFF or frontend connection. Send the registered app slug in `X-App-Id` and that app's `<credential-id>.<secret>` in `X-API-Key`. Challenge routes require a purpose-specific app scope and reject the shared `API_KEY` fallback. The delivery backend authenticates separately with its own server-to-server secret.

Use these proposed scopes:

| Scope | Purpose |
| --- | --- |
| `users:verify-email` | Issue and complete email-verification challenges for the credential's app. This preserves the existing verification authorization. |
| `users:reset-password` | Issue and complete password-reset challenges. The app must be the configured identity app. |
| `users:delete-account` | Request and complete deletion for a user authenticated in the configured identity app. |
| `users:restore-account` | Request restoration proof and restore a previously registered app grant. |

Set one `IDENTITY_APP_SLUG` for account-wide recovery and deletion. If it is unset or does not resolve to an active registered app, those flows are unavailable. A request must use that app's own credential; a credential from a different app or the shared service key cannot perform account-wide actions.

Challenge routes return only challenge metadata. They never return proof material. Issuance uses `202 Accepted` with a stable shape such as:

```json
{
  "message": "If the request is eligible, instructions will be delivered.",
  "data": {
    "challengeId": "e47be5c7-78cc-4f59-a09e-7f3759242748",
    "expiresAt": "2026-12-04T12:00:00.000Z"
  }
}
```

For syntactically valid but ineligible password-reset and restoration requests, return the same status, response shape, and expiry window. Return a random, non-redeemable challenge ID, create no usable instance, and send no delivery. This keeps account and grant eligibility out of the response. Invalid proof, expired proof, exhausted attempts, and replay return the same generic completion failure. Apply rate limits to both issuance and completion, including per-subject issuance limits shared across link and OTP methods.

## Milestone 1 endpoints

| Request | Authorization and input | Behavior |
| --- | --- | --- |
| `POST /v1/challenges/email-verification` | App headers, `users:verify-email`; `{ "userId": "…", "method": "link" }` or `"otp"` | Issue proof only for an active grant in the calling app with `email_verification.mode: "challenge"`. Completion verifies that grant only. |
| `POST /v1/challenges/password-reset` | Identity-app headers, `users:reset-password`; `{ "email": "person@example.com", "method": "link" }` or `"otp"` | Return the generic `202` shape for every valid email input. Deliver proof only when that identity has an active, email-verified grant in the identity app. |
| `POST /v1/challenges/{purpose}/{challengeId}/complete` | Same app headers and scope; see bodies below | Recheck eligibility and proof in a transaction; consume successful proof once with its associated mutation. |

Use `email-verification` and `password-reset` for `{purpose}`. Email-verification completion accepts:

```json
{ "proof": "link-token-or-six-digit-string" }
```

Password-reset completion accepts:

```json
{
  "proof": "link-token-or-six-digit-string",
  "newPassword": "a-new-password"
}
```

Successful completion returns `200 OK` in the service's existing message/data envelope. Email verification returns the user ID, app slug, and grant verification timestamp. Password reset returns a generic success message and revokes sessions for all apps. Do not include the submitted proof or password in the response, logs, audit diff, or event payload.

### Password and sign-in concurrency

Use the current Better Auth password hashing configuration. Update the password, increment a user credential version, revoke sessions, and consume the challenge in the same database transaction. During sign-in, read the credential version before password verification and compare it again under the user row lock when finalizing session creation. If a reset or deletion changed the version while verification was in flight, do not issue a session. This prevents a password checked just before a reset from creating a valid session afterward.

## Milestone 2 endpoints

| Request | Authorization and input | Behavior |
| --- | --- | --- |
| `POST /v1/challenges/account-deletion` | Identity-app headers, `users:delete-account`, a recent Bearer access token; `{ "method": "link" }` | Derive the user from the session, require a recent sign-in in the identity app, and deliver a link to the account email. Do not accept a caller-supplied user ID. |
| `POST /v1/challenges/account-deletion/{challengeId}/complete` | Same identity-app headers and scope, the same Bearer session, `{ "proof": "link-token" }` | Recheck that the session belongs to the challenge subject and remains valid; soft-delete the shared identity and revoke sessions and active grants across apps. |
| `POST /v1/challenges/account-restoration` | Previous app's headers, `users:restore-account`; `{ "email": "person@example.com", "method": "link" }` | Deliver fresh proof only when the app has a grant revoked by user-requested deletion, has opted in, and the email matches the stored identity. Keep the response opaque for ineligible requests. |
| `POST /v1/registration` | Previous app's headers, `users:restore-account`; see body below | Consume the restoration proof and restore the existing identity and this app's original grant. Return `201 Created` with the original `data.userId`. |

For the first app restoring a deleted identity, the registration body includes the existing email, `challengeId`, `proof`, and a `newPassword`. The new password becomes the identity's current password. When another app later restores its own grant, require fresh proof and the current password; do not replace it. Do not create a second user or grant. Restore only the requesting app's grant. The request is eligible only when `account.allow_reregistration` is true for that app and the old grant was revoked by account deletion. A scheduled archive or ordinary revocation cannot be restored this way.

The app-access check returns `allowed: false` for a grant not yet restored. Include `account_deleted: true` and `deletedAt` only when that app's grant was revoked by account deletion. Keep this app-specific marker until its grant is restored, even if another app has already restored the shared identity.

## cURL and Postman workflow

Use a disposable database, a local app credential with the scope under test, and a loopback-only delivery capture receiver. Point the service's authenticated challenge-delivery configuration at the receiver. The receiver stores payloads under the delivery ID and acknowledges them using the same contract as production. Inspect the captured link or OTP there, then submit it directly to the service with cURL or Postman. This exercises the production API path without a BFF or real email provider. Keep the capture receiver bound to loopback and use test accounts only.

Example email-verification issuance:

```bash
curl --request POST "$AUTH_SERVICE_URL/v1/challenges/email-verification" \
  --header "Content-Type: application/json" \
  --header "X-App-Id: $AUTH_SERVICE_APP_SLUG" \
  --header "X-API-Key: $AUTH_SERVICE_APP_CREDENTIAL" \
  --data '{"userId":"USER_ID","method":"otp"}'
```

Example completion using the OTP captured by the local receiver:

```bash
curl --request POST "$AUTH_SERVICE_URL/v1/challenges/email-verification/CHALLENGE_ID/complete" \
  --header "Content-Type: application/json" \
  --header "X-App-Id: $AUTH_SERVICE_APP_SLUG" \
  --header "X-API-Key: $AUTH_SERVICE_APP_CREDENTIAL" \
  --data '{"proof":"012345"}'
```

The OTP example deliberately keeps the proof quoted as a JSON string so leading zeroes are preserved. Replace placeholders before running. Postman can use the same headers, JSON bodies, and capture-receiver inbox. Do not copy production credentials or proofs into a shared collection.

## Verification matrix

### Migration and compatibility

- Apply the complete migration chain to a fresh disposable PostgreSQL database.
- Upgrade a database containing legacy catalog rows and challenge instances. Confirm unfinished instances are revoked, history and old type strings remain, the catalog foreign key and `challenges.catalog` are gone, and no historical rows were deleted.
- Confirm new purpose/method combinations are validated by the application registry and unknown historical type values remain readable.
- Confirm default external email verification, `account.approval` precedence and fallback, and per-app callback-origin validation.

### Milestone 1

- Verify email by both link and OTP. Test the five-attempt limit, leading-zero OTP, expiry, replay, concurrent completion, and a failed transaction rollback.
- Try a challenge ID and proof with another app credential. Verify app binding, scope rejection, service-key rejection, active-grant checks, and that proof for one app never verifies another grant.
- Verify the external verification endpoint and inline `verifiedEmail` still work for default/external apps and cannot bypass managed/challenge mode.
- For password reset, confirm identical `202` response shapes for eligible and ineligible emails and delivery only to eligible identities. Verify only the configured identity app and its scoped credential can issue or complete it.
- Confirm reset changes the password, invalidates sessions across apps, blocks old tokens, and handles concurrent sign-in using the credential-version check.
- Simulate delivery timeout, retry with the same delivery ID, acknowledgement, expiry before retry, and encrypted-payload clearing. Confirm secrets never appear in logs, audit records, or general events.

### Milestone 2

- Create one identity with grants in two apps. Confirm deletion requires the identity app, a recent sign-in, and fresh mailbox proof; then check sessions are revoked and both apps see their own deletion event and app-access state.
- Confirm the original user and grant rows remain. Restore one opted-in app and verify the same user ID and grant ID return while the other app remains blocked. Restore the second app only after its own proof and current-password check.
- Verify `account.allow_reregistration: false`, a scheduled account archive, an ordinary grant revocation, an unrelated email conflict, and an app with no prior grant are all ineligible for reuse.
- Repeat deletion and restoration and confirm every transition remains in append-only audit history. Ensure cleanup uses `deleted_at`, preserves relationships, and does not hard-delete records.

### API and operational behavior

- Check request validation, consistent envelopes, `200` completion, `202` issuance, `201` restoration, generic invalid-proof failures, and `429` rate-limit behavior.
- Verify each endpoint using only service headers and cURL/Postman; no consuming app backend is needed for API exercises.
- Confirm pending/retryable delivery payloads survive process restart, but are cleared on acknowledgement, expiry, revocation, and completion.

## Rollout order

1. Back up the database and pause scheduled jobs on old instances before changing challenge tables.
2. Apply the migration that preserves/revokes legacy instances and removes the catalog; deploy the typed-registry service and authenticated delivery adapter.
3. Configure `IDENTITY_APP_SLUG`, the trusted delivery URL and secrets, and each app's callback-origin allowlist. Keep app verification mode at `external` and account reuse disabled.
4. Validate the service with the loopback receiver, then opt apps into managed verification individually.
5. Enable password reset only after the identity app has an active, verified grant and its purpose-specific credential. Enable deletion and per-app reuse only with the milestone 2 implementation and explicit app opt-in.
6. Resume scheduled jobs after the new service is live. Monitor generic failures, delivery retries, and terminal challenge archival without logging proof material.

## Later plugin evaluation

Keep [Better Auth 2FA](https://better-auth.com/docs/plugins/2fa), [Magic Link](https://better-auth.com/docs/plugins/magic-link), and [Passkey](https://better-auth.com/docs/plugins/passkey) behind service-owned routes and typed adapters. Do not expose plugin endpoints or let a plugin auto-create accounts outside `/v1/registration`. Issue service tokens only after the plugin result, challenge requirements, app grant, approval policy, and session checks pass. Password sign-in remains available where the app policy permits it.

For passkeys, the browser or device performs WebAuthn. Postman can test options, validation, expiry, and error handling; completing the browser ceremony requires a browser or virtual authenticator fixture. Keep workspace invitations and app roles in consuming apps.
