# S02 · Authentication challenges

**Status:** Proposed specification  
**Purpose:** Add app-opt-in passwordless sign-in and new-device verification on S01's simple challenge engine.  
**Dependencies:** S01 typed purpose registry, PostgreSQL OTP storage, single-process token storage, app grants and policies, device recognition, shared session finalizer.

## Current behavior and target

Password login currently calls Better Auth and creates an internal database session before all service grant and policy checks finish. Device recognition stores an app/user digest but does not authenticate a user. Magic-link and email-OTP values in the policy catalog are not implemented.

Add email OTP sign-in, magic-link sign-in, and OTP/link verification for a new device when the app enables it. These flows require an existing eligible identity and grant. They never register users or create grants. Every primary method uses the same service-owned session finalizer. No usable session or token exists until all applicable checks pass.

## Configuration

App policies enable email OTP, magic-link token proofs, and new-device email verification. The consuming backend receives the proof in the issue response and owns delivery and confirmation pages. Use the S01 issue → verify → apply shape and fixed typed-registry method defaults; do not add a callback receiver or challenge app JSON. Existing auth.methods controls allowed methods. Account approval, IP rules, device policy, MFA, and session limits remain enforced. New methods default off. Require scoped app credentials and reject the shared service key.

## API contract

| POST route | Scope | Request | Result |
| --- | --- | --- | --- |
| /v1/auth/passwordless/email-otp | auth:passwordless | email, optional deviceId | Opaque 202 metadata |
| /v1/auth/passwordless/magic-link | auth:passwordless | email, optional deviceId | Opaque 202 metadata |
| /v1/auth/passwordless/{challengeId}/complete | auth:passwordless | proof, deviceId | Existing token-pair envelope after finalization |
| /v1/auth/device-verification | auth:device-verify | Primary-auth continuation or recent session, method | 202 metadata |
| /v1/auth/device-verification/{challengeId}/complete | auth:device-verify | Proof and the same continuation or session | Finalized session result |

Use JSON POST bodies and the shared response envelope. Return the same 202 shape for unknown and ineligible identities. Use generic invalid-proof errors, 400 validation, 401 authentication, 403 scope/policy denial, 409 session cap, 429 with Retry-After, and 503 when challenge storage is unavailable. Do not put proof in query parameters. A consuming app may build an app-owned confirmation page; it submits proof through the verification POST after explicit user confirmation.

## Business rules

Bind each proof to app, user, method, current credential version, active grant, expiry, and a browser transaction ID when same-browser completion is required. If cross-device handoff is supported, make the user confirm it through an explicit app operation. Do not auto-create users during issue or completion.

Completion consumes proof once and rechecks user state, app grant, email approval, credential version, IP rules, device policy, MFA, and session cap under the shared finalizer. A pending MFA or device check cannot leave a usable Better Auth session. Sign service tokens only after the final session transaction commits. Record new device only after successful finalization.

Email OTP and magic links prove mailbox control. They are primary methods with mailbox-level assurance, not an independent MFA factor. A passwordless email flow cannot satisfy a separate MFA requirement. A new-device challenge is a step-up and device identifiers do not count as authenticators.

Password reset and sign-in can race. Capture credential version before password verification and compare under lock before creating the session. If it changed, require another sign-in. Preserve existing behavior when new app settings are off.

## ERD

OTP challenges use S01 PostgreSQL storage. Token proofs and action-token continuations use S01's bounded process memory and disappear on restart; token-based sign-in therefore requires one service instance until a later distributed challenge store is explicitly designed.

~~~mermaid
erDiagram
  USERS ||--o{ USER_APPLICATION_ACCESS : has
  USERS ||--o{ SESSIONS : owns
  USERS ||--o{ USER_DEVICES : recognizes
  APPLICATIONS ||--o{ USER_APPLICATION_ACCESS : grants
  APPLICATIONS ||--o{ SESSIONS : scopes
  APPLICATIONS ||--o{ USER_DEVICES : scopes
  USERS {
    text id PK
    citext email UK
    bigint credential_version
    timestamptz deleted_at
  }
  USER_APPLICATION_ACCESS {
    uuid id PK
    text user_id FK
    uuid application_id FK
    text status
    timestamptz email_verified_at
    timestamptz last_successful_login_at
  }
  SESSIONS {
    text id PK
    text user_id FK
    uuid application_id FK
    text device_id FK
    timestamptz revoked_at
  }
  USER_DEVICES {
    uuid id PK
    text user_id FK
    uuid application_id FK
    bytea device_hash
    timestamptz first_seen_at
    timestamptz last_seen_at
  }
~~~

## Constraints and migration

Reuse existing grants, sessions, and app/user device digest uniqueness. Add the credential version and per-grant login timestamp if S01 has not. Add partial active-grant lookup index only if current unique index does not serve finalization. Keep method enablement in app policies and the typed purpose registry. If auth.methods needs an email OTP enum, add only that recognized value to the TypeScript catalog and forward migration. Refactor password login through the common finalizer without changing current token shape when the new methods are disabled.

## Postman walkthrough

Use bootstrapped test users and an app credential with auth:passwordless and auth:device-verify. Postman can submit the proof returned by issue directly; no delivery receiver is required for the API contract.

1. Request OTP for known and unknown emails. Compare 202 shapes and confirm no identity is created.
2. Complete valid OTP and verify tokens appear only after a session is committed.
3. Request a magic link. GET its confirmation page and verify proof remains unconsumed. Complete only through explicit POST.
4. Require new-device proof. Confirm sign-in returns no normal token before proof and exactly one session afterward.
5. Exercise revoked grants, deletion, approval denial, wrong app/user, expiry, replay, parallel completion, password-reset/login race, and process-memory restart. OTP proofs should remain verifiable across a restart while token proofs should require reissue.

## References

[Authentication API](../api/02-authentication.md) · [Better Auth Email OTP](https://better-auth.com/docs/plugins/email-otp) · [Better Auth Magic Link](https://better-auth.com/docs/plugins/magic-link) · [NIST out-of-band authenticators](https://pages.nist.gov/800-63-4/sp800-63b.html#out-of-band-authenticators)







