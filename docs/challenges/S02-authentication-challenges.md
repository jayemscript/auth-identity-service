# S02 · Authentication challenges

**Status:** Proposed specification  
**Purpose:** Add app-opt-in passwordless sign-in and new-device verification on S01's proof store.  
**Dependencies:** S01 registry/callback, app grants and policies, device recognition, shared session finalizer.

## Current behavior and target

Password login currently calls Better Auth and creates an internal database session before all service grant and policy checks finish. Device recognition stores an app/user digest but does not authenticate a user. Magic-link and email-OTP values in the policy catalog are not implemented.

Add email OTP sign-in, magic-link sign-in, and OTP/link verification for a new device when the app enables it. These flows require an existing eligible identity and grant. They never register users or create grants. Every primary method uses the same service-owned session finalizer. No usable session or token exists until all applicable checks pass.

## Configuration

Per-app JSON enables email OTP, magic link, and new-device email verification, selects link/OTP, sets callback and approved app confirmation route, and constrains expiry. Existing auth.methods controls allowed methods. Account approval, IP rules, device policy, MFA, and session limits remain enforced. New methods default off. Require scoped app credentials and reject the shared service key.

## API contract

| POST route | Scope | Request | Result |
| --- | --- | --- | --- |
| /v1/auth/passwordless/email-otp | auth:passwordless | email, optional deviceId | Opaque 202 metadata |
| /v1/auth/passwordless/magic-link | auth:passwordless | email, approved callback key | Opaque 202 metadata |
| /v1/auth/passwordless/{challengeId}/complete | auth:passwordless | proof, deviceId | Existing token-pair envelope after finalization |
| /v1/auth/device-verification | auth:device-verify | Primary-auth continuation or recent session, method | 202 metadata |
| /v1/auth/device-verification/{challengeId}/complete | auth:device-verify | Proof and the same continuation or session | Finalized session result |

Use JSON POST bodies and the shared response envelope. Return the same 202 shape for unknown and ineligible identities. Use generic invalid-proof errors, 400 validation, 401 proof/authentication, 403 scope/policy denial, 409 session cap, 429 with Retry-After, and 503 when the challenge store is unavailable. Do not put proof in query parameters. A magic-link GET opens an app confirmation page only. The app backend redeems after explicit user confirmation with POST.

## Business rules

Bind each proof to app, user, method, current credential version, active grant, expiry, and a browser transaction ID when same-browser completion is required. Require approved app-owned callback origins. If cross-device handoff is supported, make the user confirm it through an explicit app operation. Do not auto-create users during issue or completion.

Completion consumes proof once and rechecks user state, app grant, email approval, credential version, IP rules, device policy, MFA, and session cap under the shared finalizer. A pending MFA or device check cannot leave a usable Better Auth session. Sign service tokens only after the final session transaction commits. Record new device only after successful finalization.

Email OTP and magic links prove mailbox control. They are primary methods with mailbox-level assurance, not an independent MFA factor. A passwordless email flow cannot satisfy a separate MFA requirement. A new-device challenge is a step-up and device identifiers do not count as authenticators.

Password reset and sign-in can race. Capture credential version before password verification and compare under lock before creating the session. If it changed, require another sign-in. Preserve existing behavior when new app settings are off.

## ERD

Proof challenges and pending continuations are ephemeral in S01 storage.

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

Reuse existing grants, sessions, and app/user device digest uniqueness. Add the credential version and per-grant login timestamp if S01 has not. Add partial active-grant lookup index only if current unique index does not serve finalization. Keep method enablement and callback settings in per-app JSON. If auth.methods needs an email OTP enum, add only that recognized value to the TypeScript catalog and forward migration. Do not modify immutable existing app entries. Refactor password login through the common finalizer without changing current token shape when JSON options are disabled.

## Postman walkthrough

Use bootstrapped test users, an app credential with auth:passwordless and auth:device-verify, and the loopback callback receiver.

1. Request OTP for known and unknown emails. Compare 202 shapes and confirm no identity is created.
2. Complete valid OTP and verify tokens appear only after a session is committed.
3. Request a magic link. GET its confirmation page and verify proof remains unconsumed. Complete only through explicit POST.
4. Require new-device proof. Confirm sign-in returns no normal token before proof and exactly one session afterward.
5. Exercise revoked grants, deletion, approval denial, wrong app/user, expiry, replay, parallel completion, password-reset/login race, Redis loss and memory restart.

## References

[Authentication API](../api/02-authentication.md) · [Better Auth Email OTP](https://better-auth.com/docs/plugins/email-otp) · [Better Auth Magic Link](https://better-auth.com/docs/plugins/magic-link) · [NIST out-of-band authenticators](https://pages.nist.gov/800-63-4/sp800-63b.html#out-of-band-authenticators)







