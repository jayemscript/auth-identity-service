# S01 · Simple identity challenges

**Status:** Implementation specification  
**Purpose:** Add a reusable REST challenge engine and six identity operations.  
**Dependencies:** Registered apps and scoped credentials, app policies, identity grants, sessions, password hashing, audit logs, event outbox, rate limiter, PostgreSQL, and one running service instance for token challenges.

## Behavior and compatibility

| Area | Current behavior before S01 | Proposed S01 behavior |
| --- | --- | --- |
| Challenge API | The database has a generic legacy challenge catalog and instance table. There is no supported issue/verify challenge workflow. | One REST engine issues and verifies OTPs or opaque tokens, then returns a short-lived action token for the existing mutation route. |
| Proof delivery | No service-owned email delivery contract is part of the existing API. | The trusted caller receives the proof and selected recipient in the issue response. Its backend owns delivery and confirmation links. Postman can act as that caller. |
| Email verification | External verification may be attested during registration. The old email verification PUT could mark a grant directly. | External mode remains available during registration. Managed mode requires the issue → verify → PUT sequence. Every email verification PUT requires an action token and only changes the requesting app grant. |
| Sign-in approval | `account.approval` checks the requesting app grant. | The same approval rule remains. A verified grant in one app does not approve another app. |
| Account lifecycle | Cleanup can soft-delete accounts without a self-service recovery classification. | User-requested deletion and registration cleanup are distinct. Only an eligible self-deleted identity or app grant can be restored. |
| Bootstrap credentials | Older bootstrap credentials may not include challenge scopes. | New apps receive the same six challenge scopes. The migration adds missing starter scopes to eligible original bootstrap credentials; there is no need to rerun `bootstrap_apps` just for these scopes. |

Existing password sign-in, account approval defaults, and separately issued credential scopes remain unchanged. No BFF, browser framework, or email provider is required to call the REST API.

## Shared challenge flow

The app credential is sent in `X-API-Key`; `X-App-Id` selects the registered app. The credential must contain the purpose scope. The shared service key is rejected. The service returns proof only to this authenticated trusted caller; the caller is responsible for delivery and can use Postman during verification.

1. `POST /v1/challenges/{purpose}` issues a proof. The response is `202` and contains `challengeId`, `method`, `expiresAt`, `proof`, and `recipientEmail`. The service derives the recipient from the account or requested email change.
2. `POST /v1/challenges/{purpose}/{challengeId}/verify` accepts `{ "proof": "…" }`. A valid proof is consumed once and exchanged for an `actionToken`. The account is unchanged at this step.
3. The existing apply endpoint accepts `challengeId`, `actionToken`, and any mutation fields. It consumes the action token, checks its binding, locks and rechecks current state, then writes the mutation, audit record, and domain event transactionally.

For password reset and account recovery, eligible and ineligible email requests use the same `202` response shape. Ineligible requests receive a fresh `challengeId`, selected `method`, and expiry, with `proof` and `recipientEmail` set to `null`. Public app responses should remain generic; do not reveal the issue response to an unauthenticated end user.

### What the success messages mean

- `Challenge issuance accepted.` means the service prepared a challenge request. It does not mean the email was verified or account data changed.
- `Challenge proof verified.` means the proof matched and the service returned a short-lived `actionToken`. The account is still unchanged.
- The apply endpoint's success response means that operation completed. That is the step that verifies an app grant or changes account data.

### Purpose contract

| Purpose | Scope | Methods | Default | Issue body | Apply endpoint | Session and policy |
| --- | --- | --- | --- | --- | --- | --- |
| `email-verification` | `users:verify-email` | `otp`, `token` | `otp` | `userId` | `PUT /v1/registration/{userId}/email-verification` | `email_verification.mode=managed`; updates only the matching app grant |
| `password-reset` | `users:reset-password` | `otp`, `token` | `otp` | `email`; optional same-user session | `POST /v1/identity/password-reset` | Requires `identity.management=true`; optional session must be preserved through apply |
| `email-change` | `users:change-email` | `otp`, `token` | `otp` | `newEmail` | `PATCH /v1/identity/email` | Recent identity-app session; mailbox proof goes to the new address |
| `username-change` | `users:change-username` | `otp`, `token` | `otp` | `newUsername` | `PATCH /v1/identity/username` | Recent identity-app session; proof goes to the current verified address |
| `account-deletion` | `users:delete-account` | `token` | `token` | none | `POST /v1/identity/account-deletion` | Recent identity-app session and fresh mailbox proof |
| `account-recovery` | `users:restore-account` | `token` | `token` | `email` | `POST /v1/identity/account-recovery` | Fresh proof; restores the original identity and only this app's eligible prior grant |

For every apply request, include `challengeId` and `actionToken`. Email change repeats the same `newEmail`; username change repeats the same `newUsername`. Initial identity recovery requires `newPassword`; recovery of a later app grant requires `currentPassword`.

## Proof storage and lifetime

- OTP is a six-digit string. PostgreSQL stores its HMAC digest, account/app/purpose binding, recipient, target, expiry, and attempt count. It expires after five minutes and permits five attempts. Verification locks the row and consumes it atomically. An unused OTP can be verified after a process restart.
- Token proofs are cryptographically random, opaque strings. Only their HMAC digest and binding live in bounded process memory. They expire after 15 minutes and are lost when the process restarts.
- Action tokens are also random opaque strings. Only their digest and binding are kept in process memory. They expire after five minutes or the original proof expiry, whichever comes first. A process restart clears them.
- Run a single service instance while token challenges are enabled. Do not route an issued token challenge to another replica. The caller must request a fresh challenge after restart or an uncertain verify/apply result.
- `CHALLENGE_SECRET` is the sole challenge environment variable. Set a separate random value of at least 32 characters. It keys the digests for OTP, proof, and action-token values. Missing or placeholder configuration fails closed with `503` when challenge cryptography is used.
- Issuance uses the existing rate limiter across methods. A successful reissue for the same app, purpose, and user replaces the OTP or removes the old in-memory proof/action token. Other apps and purposes are independent.

The typed registry in `src/modules/challenges/challenge-purpose.registry.ts` defines methods, defaults, expiries, attempt limits, scopes, and session requirements. No app-specific JSON, callback signing secret, Redis challenge store, or challenge replica setting is required. The existing Redis-backed rate limiter may use process memory during its own Redis outage.

## Authorization and business rules

- Every issue, verify, and apply call requires the same purpose-scoped app credential. The shared service `API_KEY` is explicitly rejected.
- `identity.management=true` designates the one app allowed to issue and apply password resets, email and username changes, and account deletion. A PostgreSQL partial unique index rejects a second designation. Email verification and app-grant recovery remain app-scoped.
- `email_verification.mode` defaults to `external`. In external mode, the existing authenticated registration attestation remains available when required by the existing policy. In `managed` mode, registration cannot accept inline `verifiedEmail`; complete the managed challenge instead. The email verification PUT always needs a one-use action token.
- `account.approval` remains the sign-in gate. Challenge verification changes no account state. Apply rechecks the active user, app grant, approval-relevant data, credential version, session, and target under locks where applicable.
- Password reset requires an active, verified grant and active account. Unknown or ineligible email requests return the same issuance fields with null proof and recipient. An optional session can only request a reset for that same user.
- Email and username changes and account deletion require a session created within the recent-session window and an active, verified identity-app grant. Email proof is sent to the new address; username and deletion proof are sent to the current verified address.
- Password or username changes and identity deletion increment credential version and revoke active sessions across apps. Email change also invalidates sessions because it changes the account identity credential context. Email verification marks only the selected app grant verified.
- Recovery preserves the original user ID and existing credentials, bans, and unrelated grants. Initial self-deletion recovery restores the identity and only the requesting app's prior account-deleted grant after proof to the original mailbox; it requires `account.allow_reregistration=true` and a new password. Later app-grant recovery requires the current password and does not reactivate other grants. Cleanup and unclassified deletions cannot be recovered.
- Never put proof or action-token values in URLs, logs, audit changes, or domain events. A client may build a link, but its confirmation page must submit proof in a POST body.

## REST examples

All examples include `X-App-Id`, `X-API-Key`, and `Content-Type: application/json`. Add `Authorization: Bearer {{accessToken}}` to session-bound issue and apply calls.

### Issue an OTP

~~~http
POST /v1/challenges/email-verification
~~~

~~~json
{ "userId": "{{userId}}", "method": "otp" }
~~~

~~~json
{
  "message": "Challenge issuance accepted.",
  "data": {
    "challengeId": "otp_…",
    "method": "otp",
    "expiresAt": "2026-12-05T10:05:00.000Z",
    "proof": "004281",
    "recipientEmail": "alex@example.test"
  }
}
~~~

### Verify and apply

~~~http
POST /v1/challenges/email-verification/{{challengeId}}/verify
~~~

~~~json
{ "proof": "{{proof}}" }
~~~

~~~json
{
  "message": "Challenge proof verified.",
  "data": { "actionToken": "…", "expiresAt": "2026-12-05T10:04:00.000Z" }
}
~~~

~~~http
PUT /v1/registration/{{userId}}/email-verification
~~~

~~~json
{ "challengeId": "{{challengeId}}", "actionToken": "{{actionToken}}" }
~~~

### Other request examples

~~~json
{ "email": "alex@example.test", "method": "token" }
~~~

~~~json
{ "newEmail": "new-address@example.test", "method": "otp" }
~~~

~~~json
{ "newUsername": "alex.rivera", "method": "token" }
~~~

Account deletion body: `{ "method": "token" }`. Recovery issue body: `{ "email": "alex@example.test" }`. Recovery apply takes the email, challenge ID, action token, and either a `newPassword` or `currentPassword` as described above.

### Status and error behavior

| Status | Meaning |
| --- | --- |
| `202` | Challenge issuance accepted, including ineligible reset/recovery requests |
| `200` | Proof verified or apply completed |
| `400` | Malformed input, invalid/expired/exhausted/replayed proof, or invalid action token |
| `401` | Invalid app credential or missing/invalid required session |
| `403` | Shared service key, missing scope, policy denial, or app mismatch |
| `409` | Visible conflict or account state changed before apply |
| `429` | Issuance limit reached; response includes `Retry-After` |
| `503` | Challenge secret, PostgreSQL, or process memory unavailable; after uncertain claim request a fresh proof |

Invalid proofs and action tokens use generic error bodies so callers cannot distinguish expiry, replay, wrong recipient, app mismatch, or exhausted attempts.

## Data model and constraints

New OTP challenge instances are stored in PostgreSQL. Token proofs and action tokens are process-local. Durable identity mutations, audit entries, and outbox events remain transactionally written using the existing identity and event tables.

~~~mermaid
erDiagram
  APPLICATIONS ||--o{ OTP_CHALLENGES : owns
  USERS ||--o{ OTP_CHALLENGES : subject
  USER_APPLICATION_ACCESS ||--o{ OTP_CHALLENGES : grant
  USERS ||--o{ ACCOUNTS : credentials
  USERS ||--o{ AUTH_SESSIONS : sessions
  APPLICATIONS ||--o{ USER_APPLICATION_ACCESS : grants
  APPLICATIONS ||--o{ APPLICATION_POLICY_ENTRIES : policy
  APPLICATION_CREDENTIALS ||--o{ APPLICATION_CREDENTIAL_SCOPES : scopes
  OTP_CHALLENGES {
    text challenge_id PK
    uuid application_id FK
    text purpose
    uuid user_id FK
    uuid grant_id
    text recipient_email
    bigint credential_version
    uuid session_id
    text target
    jsonb operation_data
    text proof_digest
    timestamptz expires_at
    smallint attempt_count
    smallint max_attempts
    timestamptz consumed_at
  }
  USERS {
    uuid id PK
    bigint credential_version
    timestamptz deleted_at
    text deletion_reason
  }
  USER_APPLICATION_ACCESS {
    uuid id PK
    uuid user_id FK
    uuid application_id FK
    timestamptz email_verified_at
    text status
    text revocation_reason
  }
~~~

`challenges.otp_challenges` is the only new live challenge table. Its unique `(application_id, purpose, user_id)` key means a reissue replaces that subject's prior OTP row. Its expiry index supports scheduled deletion. `challenge_id` is the primary key; the app, purpose, and user are checked together during verification. `attempt_count` cannot exceed `max_attempts`, and the row lock ensures only one successful claim. `consumed_at` is set on successful verification or after the final failed attempt.

The migration also adds `identity.users.credential_version` and `deletion_reason`, `identity.user_application_access.revocation_reason`, indexes for active grants and open sessions, the policy definitions listed above, event catalog entries, and the partial unique identity-management policy index. Historical legacy challenge rows remain in `challenges.instances`; unfinished rows are marked revoked and every legacy proof digest is cleared. `challenges.catalog` is removed.

## Migration and configuration order

1. Keep migrations through `1796500000000-UnifyRegistrationAndSoftDeleteCleanup` unchanged.
2. Apply the single replacement migration `1796600000000-SimplifyIdentityChallenges`.
3. Set `CHALLENGE_SECRET` to a separate random secret of at least 32 characters. Keep only this challenge variable in `.env`.
4. The migration backfills challenge scopes onto eligible original bootstrap credentials. Do not rerun `bootstrap_apps` just to add those scopes, and do not recreate apps, credentials, or users.
5. Plan app slugs and policy values before using the app. Defaults are `email_verification.mode=external`, `identity.management=false`, and `account.allow_reregistration=false`. The policy seed inserts values once and rejects conflicting reruns. In external mode, `email_verification.required=true` requires matching caller-attested email during registration. For managed verification, set `email_verification.mode=managed` and `account.approval=email_verification`; an explicit `account.approval` takes precedence over the legacy `email_verification.required` fallback. Designate exactly one identity app and enable self-deletion recovery only when intended.
6. Keep the service at one running instance while token methods are enabled. OTP rows survive restarts; token proofs and all action tokens do not.

The policy seed command only configures app policies; it does not create or replace apps, credentials, or users. It inserts missing keys, accepts identical reruns, and rejects conflicting values. App policy entries are immutable after insertion; the unique index prevents a second identity-management app.

Example policy seed (replace names/slugs with the already registered apps; combine entries if one app has both roles):

~~~json
[
  {
    "app_name": "Example App",
    "app_slug": "example-app",
    "policy": [
      { "key": "email_verification.mode", "value": "managed" }
    ]
  },
  {
    "app_name": "Example Identity App",
    "app_slug": "example-identity-app",
    "policy": [
      { "key": "identity.management", "value": true },
      { "key": "account.allow_reregistration", "value": true }
    ]
  }
]
~~~

Run it with `make bootstrap_apps_policies SEED_FILE=path/to/challenge-policies.json`. Set `account.allow_reregistration` to true only if that identity app should permit self-deleted identity recovery.

## Postman walkthrough

Import [`postman/S01-simple-challenges.postman_collection.json`](../../postman/S01-simple-challenges.postman_collection.json). Set collection variables for `baseUrl`, `appSlug`, `appCredential`, `identityAppSlug`, `identityAppCredential`, `otherAppSlug`, `otherAppCredential`, `email`, `password`, `userId`, and the test grant IDs. Use only disposable bootstrap identities: apply operations change credentials and account state.

The collection covers all six issue → verify → apply flows, OTP and token variants where supported, proof/app binding, replay, wrong-session rejection, reset/recovery requests, cross-app session revocation, and concurrent apply. It stores `challengeId`, `proof`, and `actionToken` in temporary collection variables between requests. Postman is the authenticated proof recipient; no callback receiver, email provider, client app, or BFF is needed.

Before running:

1. Apply the migration and configure `CHALLENGE_SECRET`.
2. Enable managed verification for the app used by the email verification requests.
3. Designate one identity app with `identity.management=true`. Use it for reset, email/username changes, and deletion. Make the main test user active with a verified grant in that app and in `otherAppSlug` for the cross-app session-revocation check.
4. Set `account.allow_reregistration=true` on the identity app if the collection will test full restoration after self-deletion.
5. For OTP and token email-verification runs, provide separate active unverified grant subjects. The collection uses a separate app credential for cross-app rejection. The migration backfills S01 scopes onto eligible original bootstrap credentials; no bootstrap rerun is needed for those scopes.
6. Run login immediately before session-bound issue calls. Reset, email change, username change, and deletion revoke sessions; login again for later steps.
7. To test expiry, issue a token proof and wait 15 minutes before verifying it. Run concurrent apply requests in separate Postman tabs with the same action token; only one should succeed.

Confirm that OTP apply works after a service restart if the OTP was not yet verified; token proof and action token requests must be reissued after a restart. A failed apply may have consumed its action token, so inspect the result and request fresh proof where the mutation did not complete.

## Focused unit verification

Unit tests under `test/unit/challenges` call challenge rules, cryptography, and memory-storage functions directly. They cover expiry, attempt caps, replay, app/purpose/session binding, reissue invalidation, secret configuration, recovery eligibility, and idempotent starter-scope reconciliation. They do not exercise HTTP controllers, PostgreSQL queries, or full API/database flows. The end-to-end workflow is verified manually with Postman after the migration is applied.
