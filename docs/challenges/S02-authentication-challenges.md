# S02 · Passwordless authentication and new-device checks

**Status:** proposed follow-on; depends on completing S01 and its Postman walkthrough.

## Scope

Add email OTP sign-in, magic-link token sign-in, and email OTP or token verification for a new device. These flows authenticate an existing account in the app selected by X-App-Id. They do not register accounts, link accounts, create SSO, send messages, or create an app membership record.

The consuming app decides whether to show these sign-in choices. There is no app policy table, per-app auth configuration, or per-credential scope list. The service's typed challenge registry defines allowed purposes and methods. Its issue response returns proof to the app caller; the app handles any presentation or delivery outside this service.

## Current behavior and target

Password login finds an app-local identity using the selected app and creates a session only after checking its password, verification status, account state, IP rules, device record, and fixed session limits. Device recognition stores an app/user digest but does not authenticate a user.

All sign-in methods will use one session finalizer. It rechecks the app-local user, password credential version where relevant, verification state, ban/status, IP rules, MFA continuation when S03 exists, device state, and session limit before issuing service tokens.

## API contract

All routes require the active credential for the app in X-App-Id. No service key, operation scopes, or user membership grant is used.

| POST route | Request | Result |
| --- | --- | --- |
| /v1/auth/passwordless/email-otp | email, optional deviceId | Opaque 202 challenge metadata |
| /v1/auth/passwordless/magic-link | email, optional deviceId | Opaque 202 challenge metadata |
| /v1/auth/passwordless/{challengeId}/verify | proof | Short-lived action token |
| /v1/auth/passwordless/{challengeId}/complete | challengeId, actionToken, optional deviceId | Token pair after finalization |
| /v1/auth/device-verification | challenge ID from a pending login, method | 202 challenge metadata |
| /v1/auth/device-verification/{challengeId}/verify | proof and the same pending login | Short-lived action token |
| /v1/auth/device-verification/{challengeId}/complete | challengeId, actionToken and pending login | Finalized session result |

Return the same issuance response for unknown and ineligible email addresses. Use generic invalid-proof errors, 400 for malformed input, 401 for invalid credentials or session, 403 for wrong-app/account state, 409 for session-cap conflicts, 429 with Retry-After, and 503 when challenge storage is unavailable. Never put proof in a query parameter.

## Business rules

- Passwordless email and magic links are mailbox proof for an existing active, verified app account. They never create an account.
- New-device verification is bound to the app-local user, device digest, login continuation, expiry, and credential version.
- Email OTP and magic links are primary sign-in methods with mailbox-level assurance. They do not satisfy a separate MFA factor.
- A pending challenge or device check cannot create a usable session or token. Verify consumes proof once; completion uses a single-use action token and one shared session finalizer.
- A password reset racing with password login increments credential_version. Login compares the captured version under the user lock before it creates a session.
- Keep the S01 fixed session defaults: 15-minute access token, seven-day idle window, 30-day hard lifetime, at most three active sessions per account, least-recently-refreshed eviction on the fourth login, and refresh reuse detection.
- OTP proof remains in PostgreSQL through service restart. Token proofs and action tokens are process-local and require one service instance; reissue after restart.

## ERD

~~~mermaid
erDiagram
  APPLICATION ||--o{ USER : owns
  USER ||--o{ SESSION : opens
  APPLICATION ||--o{ SESSION : scopes
  USER ||--o{ USER_DEVICE : recognizes
  APPLICATION ||--o{ USER_DEVICE : scopes
  USER ||--o{ OTP_CHALLENGE : receives
  USER {
    text id PK
    uuid application_id FK
    citext email
    bigint credential_version
    timestamptz deleted_at
  }
  SESSION {
    text id PK
    text user_id FK
    uuid application_id FK
    uuid device_id FK
    timestamptz revoked_at
  }
  USER_DEVICE {
    uuid id PK
    text user_id FK
    uuid application_id FK
    bytea device_hash
    timestamptz first_seen_at
    timestamptz last_seen_at
  }
  OTP_CHALLENGE {
    text challenge_id PK
    text user_id FK
    uuid application_id FK
    text purpose
    text proof_digest
    timestamptz expires_at
  }
~~~

## Constraints and migration

S01 already makes user identity app-local, binds sessions to that app, and supplies device recognition. Add only fields or indexes needed for a pending login continuation and device verification, with FKs to application_id + user_id. Do not add grants, policy rows, scopes, or app configuration. Reuse the OTP challenge table and process memory token store.

## Postman walkthrough

Use an app credential and a verified app-local account. Postman receives proof directly from issue; no mail provider or callback is needed for API testing.

1. Request OTP and magic-link challenges for known and unknown emails. Compare 202 response shapes.
2. Verify a valid proof and confirm no session exists until completion.
3. Complete a valid passwordless challenge and confirm one session and token pair are returned.
4. Start new-device verification and confirm no normal token is returned before completion.
5. Test wrong app, wrong account, expiry, replay, concurrent completion, password reset/login race, and process restart.

## References

[S01 identity challenges](./S01-identity-challenges.md) · [Authentication API](../api/02-authentication.md) · [Better Auth Email OTP](https://better-auth.com/docs/plugins/email-otp) · [Better Auth Magic Link](https://better-auth.com/docs/plugins/magic-link) · [NIST out-of-band authenticators](https://pages.nist.gov/800-63-4/sp800-63b.html#out-of-band-authenticators)
