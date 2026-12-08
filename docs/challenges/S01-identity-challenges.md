# S01 · App-local identity and simple challenges

**Status:** implementation in progress. The migration has not been applied to the user's database and the Postman walkthrough has not been run.

## What changes

| Area | Existing model | S01 model |
| --- | --- | --- |
| User ownership | One global user may have access grants for multiple apps. | Every user row belongs to exactly one app. Signing up in another app creates a different user ID and password credential. |
| Identifier uniqueness | Email and username are global. | Email and username are unique within an app. Soft deletion keeps those identifiers reserved for recovery. |
| Email verification | Apps may use external attestation or policy-controlled managed verification. | Every app requires the account's email to be verified by this service before a session can be created. Inline verified-email claims are rejected. |
| App authorization | Credentials have scopes and apps have policy entries. | An app credential authorizes service operations for that app. There are no per-operation scopes or per-app policies. |
| Challenges | Challenge catalog and old challenge instances are present, without this REST flow. | Issue proof → verify proof → apply one change. OTP digests are in PostgreSQL; token proofs and action tokens are in process memory. Account owners can also unlock a temporary login lock by proving their verified email. |
| Delivery | No SMTP or challenge message sender is part of the service. | The issue response returns proof to the authenticated caller. The caller decides how to present or deliver it. Postman can run the complete API flow directly. |

No account linking or SSO is included. Two accounts that happen to represent the same person remain independent.

This S01 design covers email-based password reset, unlock, deletion, recovery, and email changes. Phone-only signup and sign-in are documented in the registration and authentication APIs. Phone changes and recovery for lost or reassigned login numbers remain a separate release.

## Account ownership rule

Each identity lookup and mutation uses both the user ID and the credential's application ID. The database requires an application ID on every user and uses composite foreign keys to keep sessions and OTP rows attached to the same app-owned user.

As a result, changing the password, email, or username in Merchant cannot affect the account or sessions in Customer. Deleting or recovering an account in one app does not change another app. Business roles remain in the consuming app.

## Challenge flow

Every call uses the app slug in **X-App-Id** and that app's active **X-API-Key**. The shared service key is rejected on **/v1**.

1. Issue with **POST /v1/challenges/{purpose}**. The 202 response includes **challengeId**, **method**, **expiresAt**, **proof**, and **recipientEmail**. Ineligible password-reset and account-recovery requests return the same shape with proof and recipientEmail set to null.
2. Verify with **POST /v1/challenges/{purpose}/{challengeId}/verify** and a JSON body containing proof. The service consumes a valid proof once and returns a short-lived actionToken. No account data changes yet.
3. Apply the action through its existing endpoint using challengeId and actionToken. The service consumes the action token once, locks and rechecks the app-owned account, then writes the change, audit record, and domain event in one PostgreSQL transaction.

The issue response is intended for the trusted app backend. In local development, Postman can read the proof and submit it directly. The service does not send email or SMS, build links, host confirmation pages, or call a delivery callback.

## Purpose reference

| Purpose | Methods | Apply route | Required state |
| --- | --- | --- | --- |
| Email verification | otp or token | PUT /v1/registration/{userId}/email-verification | Verify only the user ID and app that issued the challenge. |
| Password reset | otp or token | POST /v1/identity/password-reset | Active, verified account with a password credential. An optional session must be the same user and is bound through apply. |
| Email change | otp or token | PATCH /v1/identity/email | Recent session. Proof is issued for the exact new email address. |
| Username change | otp or token | PATCH /v1/identity/username | Recent session. Proof is sent to the account's current verified email; apply uses the exact bound username. |
| Account deletion | token only | POST /v1/identity/account-deletion | Recent session and fresh mailbox proof. Soft-delete only this app account and revoke its sessions. |
| Account recovery | token only | POST /v1/identity/account-recovery | Restore only an account self-deleted in this app. Apply supplies newPassword; after successful mailbox proof, the response includes the original deletedAt timestamp. |
| Account unlock | otp or token | POST /v1/identity/account-unlock | Restore sign-in after proving the verified email for the original active temporary lock. No user session is required. |

The default method is OTP for purposes supporting both methods and token for deletion and recovery. OTPs are six digits, last five minutes, and allow five attempts. Token proofs last fifteen minutes. Action tokens last up to five minutes and never outlive their proof.

Login locks after ten failed password attempts within fifteen minutes. The first lock lasts one minute, the second two minutes, and further locks within an hour after the last successful login last five minutes. An active lock continues to return the generic login 401 and blocked requests do not extend it. The login route also has a limit of 30 requests per app and client IP per minute.

Account unlock uses the same issue → verify → apply engine. Eligible issuance returns proof only for an active, verified account with a live temporary lock. Ineligible requests return the same 202 response shape with proof and recipientEmail set to null. Verification returns lockedUntil only after valid proof. Apply unlocks only the original lockout ID and expiry. A stale challenge returns 409. Password reset also clears active temporary locks and records the source in the audit log. `unlocked_by_user_id` is removed; lockout history, attempt rows, and IP limits remain.

### Request examples

Issue email verification:

~~~http
POST /v1/challenges/email-verification
X-App-Id: merchant
X-API-Key: <credential-id>.<secret>
Content-Type: application/json

{ "userId": "<merchant-user-id>", "method": "otp" }
~~~

Verify the returned proof:

~~~http
POST /v1/challenges/email-verification/<challenge-id>/verify
X-App-Id: merchant
X-API-Key: <credential-id>.<secret>
Content-Type: application/json

{ "proof": "<six-digit-proof>" }
~~~

Apply the action token to that same account:

~~~http
PUT /v1/registration/<merchant-user-id>/email-verification
X-App-Id: merchant
X-API-Key: <credential-id>.<secret>
Content-Type: application/json

{ "challengeId": "<challenge-id>", "actionToken": "<action-token>" }
~~~

Success is returned in the standard envelope, for example:

~~~json
{
  "message": "The email address was verified for this app.",
  "data": {
    "userId": "<merchant-user-id>",
    "appId": "<merchant-app-id>",
    "verifiedAt": "<timestamp>"
  }
}
~~~

The first response means the challenge request was accepted; it does not mean the account changed. Verification means the proof matched; it still does not change the account. The apply response confirms the actual change.

## Authorization, errors, and retry behavior

- Issue, verify, and apply require the matching registered app credential. A key for Customer cannot access Merchant data.
- Email and username changes and deletion require the same recent session through issue, verify, and apply. The service checks the original session before proof consumption and again before mutation.
- Password reset and recovery issue responses do not reveal whether an account is eligible.
- Malformed requests return 400. Invalid credentials or sessions return 401. Wrong-app credentials and denied account state return 403. Visible identifier or state conflicts return 409. Throttling returns 429 with Retry-After. Challenge storage or secret failures return 503.
- A proof or action token is single-use. Reissue replaces the earlier unused challenge and action token for that app, purpose, and account. After an uncertain verification or apply failure, check account state and issue a fresh proof if needed.
- Challenges use PostgreSQL OTP rows and process memory for token proofs and action tokens. A process restart invalidates token proofs and all action tokens; issue a fresh challenge. OTP proof rows survive a restart. Run one service instance for token challenge testing.
- Proofs and action tokens must not be logged or copied to audit records or events. The service returns the proof only in the authenticated issue response.

## Data model

~~~mermaid
erDiagram
  APPLICATION ||--o{ APPLICATION_CREDENTIAL : has
  APPLICATION ||--o{ USER : owns
  USER ||--|| USER_CONFIG : has
  USER ||--o{ PASSWORD_CREDENTIAL : uses
  USER ||--o{ SESSION : opens
  USER ||--o{ OTP_CHALLENGE : receives
  APPLICATION ||--o{ SESSION : scopes
  APPLICATION ||--o{ OTP_CHALLENGE : scopes
~~~

| Table | Purpose and important constraints |
| --- | --- |
| apps.applications | Registered app identity and immutable slug. |
| apps.application_credentials | Hashed app keys. A partial unique index allows one active key per app. Rotating a key revokes and replaces it in one transaction. |
| identity.users | One local account with required application_id, email, username, verification status, deletion state, and credential version. Unique (application_id, email) and (application_id, username) reserve values even after soft deletion. |
| identity.accounts | Password credential for a local user. A partial unique index permits one credential-provider row per user. |
| identity.user_configs | Local account status, ban state, registration source, and cleanup eligibility. It has no session override or cross-app membership. |
| auth.sessions | A user and application pair, with idle expiry, hard expiry, refresh generation, revocation, and optional device ID. Composite keys and foreign keys enforce same-app ownership. |
| challenges.otp_challenges | Keyed proof digest, app/user/purpose/target/session binding, expiry, attempt count, and consumption time. Unique (application_id, purpose, user_id) replaces the prior OTP for that account and purpose; an expiry index supports scheduled cleanup. |
| security.ip_rules, security.email_domain_rules | Existing per-app network and email-domain protections. These are retained separately from removed app policies. |
| security.audit_logs, events.domain_events, events.webhook_deliveries | Durable change history and the existing domain event outbox. Proof values are never included. |

Token proofs and action tokens have no database rows; the process stores only their digests.

## Migration order and rollout

This refactor replaces the old migration history with two ordered baselines for a **fresh database**, followed by the account-unlock migration:

1. AppLocalIdentityBaseline creates apps, local users, password credentials, app credentials, and sessions.
2. ChallengesSecurityEventsBaseline creates OTP challenges, security controls, and event/outbox tables.
3. AccountUnlockChallenge removes the unused lockout actor column and permits the account-unlock OTP purpose. It preserves existing lock records and expirations.

Replacing the migration history is not an in-place upgrade for an already migrated database. Create a fresh database, then apply all three migrations in order. This implementation does not run or reset the database.

Bootstrap remains two commands: bootstrap_apps and bootstrap_users. bootstrap_users creates one independent account per listed app. Use separate seed entries with different passwords when the app-local accounts need different passwords. No policy or scope bootstrap is used. The issue-app-credential command rotates the app's sole active key.

## Postman walkthrough

Use Postman with the app's registered key and slug. For account unlock, issue with `{ "email": "user@example.test" }` to use OTP, or `{ "email": "user@example.test", "method": "token" }` to use a link token. Submit the returned proof to `/v1/challenges/account-unlock/<challenge-id>/verify`, then submit `challengeId` and `actionToken` to `/v1/identity/account-unlock`. The same app credential is used for all three requests, and no Bearer user token is required. Test both methods, wrong-app credentials, replay, expiry, lock expiry or replacement between verify and apply, and password reset during a lock. Confirm `lockedUntil` appears only after proof verification.

Postman can act as the trusted caller and read the proof from the issue response. No BFF, client framework, SMTP, SMS provider, callback receiver, or test-only endpoint is required.

Use disposable identities because reset, email/username changes, deletion, and recovery change the account. Verify the same email separately under two apps, then confirm that the two user IDs and password credentials are independent. After resetting, changing, deleting, or recovering one account, sign in to the other app and confirm its credentials and sessions still work.

Focused Jest tests call lockout policy and challenge business functions directly with fakes. They do not exercise HTTP controllers or PostgreSQL queries. The manual Postman walkthrough is the API/database verification. Skip lint and build checks for this change.
