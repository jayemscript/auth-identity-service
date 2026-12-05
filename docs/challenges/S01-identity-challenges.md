# S01 · Identity challenges

**Status:** Proposed specification  
**Purpose:** Establish shared challenge registry, ephemeral proof store, delivery contract, and identity flows.  
**Dependencies:** Registration, app credentials/policies, grants, sessions, audit, events.

## Current behavior and target

Registration creates a global identity and app grant. Email verification uses inline verified-email input or **PUT /v1/registration/{userId}/email-verification**. Challenge code currently stores proof digests in **challenges.instances** and reads **challenges.catalog**. Soft deletion exists. Recovery, email change, and username change are absent.

Keep external email verification as the default. Apps opt into managed verification. A proof changes only the matching app grant or identity operation. Password reset, email change, and deletion require the configured identity app. Recovery restores only a grant revoked through eligible user-requested deletion.

## Registry, configuration, and storage

Define purpose handlers and security limits in a typed registry. Each purpose declares methods, expiry, attempt cap, scope, session need, proof binding, callback template, and completion handler. App JSON keyed by registered app slug enables purposes and sets callback routes and WebAuthn settings. Validate it at startup. App configuration cannot define handlers or relax code limits.+
Example validated app configuration:
~~~json
{
  "appSlug": "{{registeredAppSlug}}",
  "challengeSettings": {
    "enabledPurposes": ["email_verification", "password_reset"],
    "methods": {
      "email_verification": ["link", "otp"],
      "password_reset": ["link", "otp"]
    },
    "callback": {
      "url": "https://backend.example.test/internal/challenges/deliver",
      "secretRef": "challenge-delivery-key"
    },
    "confirmationBaseUrl": "https://app.example.test/confirm"
  }
}
~~~
The service resolves the secret reference from deployment configuration. The registered app slug must match the JSON key. Validate allowed purposes, methods, HTTPS callback origin, and confirmation origin against operator allowlists before serving requests.

Use Redis when available. When absent or unavailable, bounded process memory can issue new proofs in a single-instance deployment. A proof stays in its issuing store, expires there, and memory state is lost on restart. Set CHALLENGE_DEPLOYMENT_MODE explicitly to single or multi. Use single for local/single-instance operation and multi for replicas. Multi-replica deployments require Redis and return 503 for challenge operations during Redis outage. Never move live proofs between stores. Include CHALLENGE_STORE_EPOCH in the Redis namespace and rotate it after uncertain Redis recovery to invalidate old keys. Require reissue after recovery. Reject issuance at the memory capacity limit.

An ephemeral record contains ID, app, purpose, method, subject binding, keyed proof digest, expiry, attempt count, state, account/credential version, and delivery ID. OTP is a six-digit string. Link proof is a cryptographically random token. Claim and count failures atomically. Share issuance limits across methods.

Deliver proof only to the consuming backend through an authenticated internal callback. Sign the exact body with an app-specific secret and timestamp. Retry using the same delivery ID. Encrypt the temporary callback payload in the live store and remove it after acknowledgment, expiry, completion, or revocation. The browser receives challenge metadata only. App pages proxy completion POSTs through their backend.

## API contract

Require **X-App-Id** and a scoped app credential in **X-API-Key**. Reject the shared service key. Never place proof in URL, query, logs, audit changes, or events. Use JSON POST bodies and the existing response envelope. Return opaque 202 metadata for eligible and ineligible recovery/reset requests. Use a generic completion failure for unknown, wrong, expired, exhausted, consumed, wrong-app, or wrong-purpose proof. Return 400 malformed input, 401 unauthenticated, 403 insufficient scope, 409 visible uniqueness conflict, 429 throttled with Retry-After, and 503 when proof storage is unavailable.

| POST route | Scope | Session | Inputs |
| --- | --- | --- | --- |
| /v1/challenges/email-verification | users:verify-email | No | userId, method |
| /v1/challenges/password-reset | users:reset-password | No | email, method |
| /v1/challenges/email-change | users:change-email | Recent identity-app | newEmail, method |
| /v1/challenges/username-change | users:change-username | Recent identity-app | newUsername, method |
| /v1/challenges/account-deletion | users:delete-account | Recent identity-app | method |
| /v1/challenges/account-recovery | users:restore-account | No | email, method |
| /v1/challenges/{purpose}/{challengeId}/complete | matching scope | Per purpose | proof and operation fields |

## Business rules

- Verification updates only the requesting active grant. Managed mode rejects inline verification and the existing PUT endpoint as bypasses.
- Reset is identity-app-only. Update password/version, revoke all sessions, audit, and enqueue events transactionally using current password hashing.
- Email change needs recent identity-app authentication and proof to the new email. Lock user, enforce case-insensitive uniqueness, clear verification for all grants, revoke sessions, and audit.
- Username change needs recent authentication and proof through the current verified channel. Enforce case-insensitive uniqueness and revoke sessions.
- Deletion needs recent original authentication time and mailbox proof. Soft-delete with user-requested reason, revoke grants/sessions, invalidate related challenges, audit, and enqueue events. Preserve rows.
- Recovery requires original email, app opt-in, fresh proof, and a prior grant revoked specifically by self-deletion. Restore the same user/grant IDs and only this app grant. First restore sets password. Later restore requires current password. Do not restore app roles or MFA automatically.

Claim proof once before the database mutation. Redis and PostgreSQL cannot share a transaction. Never re-enable uncertain proof. If the SQL result is unknown, require a new challenge. Guard durable effects with locked current versions and unique state transitions.

## ERD

Challenge state is ephemeral. Legacy SQL challenge rows remain only as revoked history without proof.

~~~mermaid
erDiagram
  USERS ||--o{ USER_APPLICATION_ACCESS : has
  USERS ||--o{ ACCOUNTS : owns
  USERS ||--o{ SESSIONS : owns
  APPLICATIONS ||--o{ USER_APPLICATION_ACCESS : grants
  APPLICATIONS ||--o{ SESSIONS : scopes
  USERS {
    text id PK
    citext email UK
    citext username UK
    bigint credential_version
    timestamptz deleted_at
    text deletion_reason
  }
  USER_APPLICATION_ACCESS {
    uuid id PK
    text user_id FK
    uuid application_id FK
    text status
    text revocation_reason
    timestamptz email_verified_at
  }
  ACCOUNTS {
    uuid id PK
    text user_id FK
    text provider_id
    text password_hash
  }
  SESSIONS {
    text id PK
    text user_id FK
    uuid application_id FK
    timestamptz revoked_at
  }
~~~

## Constraints and migration order

Preserve unique case-insensitive email/username, unique user/app grant, and session app/user indexes. Add credential version and constrained deletion/revocation reasons. Add partial active-grant and session-revocation indexes. Add a forward migration that first revokes unfinished legacy instances and clears proof digests, then drops the catalog FK/table while preserving instance metadata. Add identity/grant fields and indexes. Keep challenge enablement, methods, callbacks, and expiry in validated app JSON. Reuse existing account approval policy behavior. Never edit applied migrations.

## Postman walkthrough

Use a disposable database, bootstrapped users, scoped app credentials, and loopback callback capture. Configure test callback settings in app JSON.

1. Issue email verification, read OTP from capture, complete by POST, and confirm only one app grant changed.
2. Enable managed mode and confirm both old verification paths cannot bypass it.
3. Compare reset 202 responses for eligible and ineligible emails. Complete reset and check cross-app session revocation.
4. Exercise wrong app/purpose/recipient, leading-zero OTP, expiry, attempts, replay, concurrent completion, callback retry, memory restart, Redis outage/recovery.
5. Delete and restore eligible test accounts. Confirm original IDs and that cleanup/admin revocations cannot restore.

## References

[Registration API](../api/01-registration.md) · [Authentication API](../api/02-authentication.md) · [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) · [Current proposal](../challenges.md)








