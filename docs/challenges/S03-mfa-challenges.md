# S03 · MFA challenges

**Status:** Proposed specification  
**Purpose:** Add enrolled factors and enforce them before a service session is issued.  
**Dependencies:** S01 OTP database and process-memory token challenge engine, S02 session finalizer, app WebAuthn settings, installed SimpleWebAuthn server package.

## Current behavior and target

MFA policy keys exist but are not enforced. User phone number has no verification timestamp. Better Auth currently enables username and JWT plugins, while SimpleWebAuthn server is already installed.

Add TOTP, SMS OTP sent to a previously verified phone, WebAuthn passkeys, and single-use recovery codes. A required MFA factor is independent of email OTP, magic links, and new-device email verification. A pending factor flow has no ordinary access token, refresh token, or usable session.

PIN and biometric checks happen locally on the user's authenticator during WebAuthn user verification. The server stores public credential material and the signed result, never a face image, fingerprint template, or device unlock PIN.

## Configuration

App policy and trusted service configuration control allowed methods and WebAuthn RP ID, accepted origins, and issuer. Do not add S01 challenge callbacks or app challenge JSON. Existing mfa.required and mfa.methods become enforced after explicit opt-in and an enrollment path. Keep defaults off for existing apps. SMS requires a separately verified phone and an alternative factor for apps that require MFA. The consuming backend receives app-delivered SMS proof from the challenge issue response and sends the text.

## API contract

| POST/DELETE route | Scope | Input and outcome |
| --- | --- | --- |
| /v1/mfa/enrollment/totp | mfa:enroll | Recent session or approved enrollment continuation plus reauthentication |
| /v1/mfa/enrollment/totp/complete | mfa:enroll | Initial code, factor activates after verification |
| /v1/mfa/enrollment/sms | mfa:enroll | Recent session or approved enrollment continuation and verified phone |
| /v1/mfa/enrollment/passkey/options | mfa:enroll | Recent session or approved enrollment continuation, creation options |
| /v1/mfa/enrollment/passkey/complete | mfa:enroll | Ceremony ID and registration response |
| /v1/mfa/challenge | mfa:verify | Primary-auth continuation and allowed factor |
| /v1/mfa/challenge/{id}/complete | mfa:verify | Code, assertion, or recovery code |
| DELETE /v1/mfa/factors/{factorId} | mfa:manage | Recent session and step-up |

Require purpose-scoped app credentials, never the shared service key. Return secrets and recovery codes once to the trusted backend. Use validated POST bodies and generic factor errors. Return 400 invalid shape, 401 proof failure, 403 app scope/policy denial, 409 last-required-factor conflict, 429 throttling, and 503 proof-store outage.

## Business rules

Encrypt pending and active TOTP secrets with an operator-managed key. Enrollment activates only after a valid code. Track accepted time step and reject replay. SMS delivery is owned by the consuming app backend using the proof returned by the service. A phone is eligible only after its ownership challenge. Changing the number requires fresh verification.

Use SimpleWebAuthn option generation and verification with the app's RP ID and exact allowed origins. Bind each ceremony to app, user, operation, expiry, and session or pending-auth continuation. Require user presence and policy-required user verification. Reject mismatched RP, origin, subject, operation, nonce, expired or replayed ceremonies, and duplicate credential IDs.

Generate recovery codes once and store only keyed digests. Consume atomically and audit use. Factor enrollment, replacement, and removal require recent session authentication plus an existing factor when one is enrolled. First-factor enrollment uses password reauthentication or an approved primary continuation. Password reset and account restore do not disable MFA. Lost-factor recovery remains a separate policy path and cannot silently satisfy required MFA with mailbox proof.

Primary authentication returns a short-lived continuation when MFA is required. Only the common session finalizer can complete login. It rechecks account, grant, approval, credential version, IP rules, MFA enrollment, and session limits. Factor changes invalidate pending continuations. SMS is a restricted option, not an assertion of high assurance.

## ERD

Token ceremony nonces and pending continuations use S01 process memory and require one service instance. OTP proof digests use the S01 PostgreSQL table. A restart clears token continuations; callers must restart the ceremony and request fresh proof.

~~~mermaid
erDiagram
  USERS ||--o{ MFA_FACTORS : enrolls
  USERS ||--o{ MFA_RECOVERY_CODES : owns
  APPLICATIONS ||--o{ MFA_FACTORS : scopes
  APPLICATIONS ||--o{ MFA_RECOVERY_CODES : scopes
  USERS ||--o{ SESSIONS : owns
  APPLICATIONS ||--o{ SESSIONS : issues
  USERS {
    text id PK
    text phone_number
    timestamptz phone_verified_at
  }
  MFA_FACTORS {
    uuid id PK
    text user_id FK
    uuid application_id FK
    text factor_type
    text credential_id
    bytea public_key
    bytea encrypted_secret
    bigint sign_count
    text status
  }
  MFA_RECOVERY_CODES {
    uuid id PK
    text user_id FK
    uuid application_id FK
    bytea code_digest
    timestamptz consumed_at
  }
  SESSIONS {
    text id PK
    text user_id FK
    uuid application_id FK
    text assurance
    timestamptz revoked_at
  }
~~~

## Constraints and migration

Add phone_verified_at and normalized factor/recovery-code tables. Use FKs to user and app, factor-type/status checks, unique passkey credential ID per app/RP, and indexes for active factors by app/user and unused recovery codes. Store encrypted TOTP secret, WebAuthn public key and counter, and keyed code digests. Keep app enrollment state normalized. Keep factor allowlists and WebAuthn settings in app policy or trusted service configuration. Reuse existing mfa.required and mfa.methods policy definitions for enforcement. Do not change immutable existing app values. Provide opt-in only after enrollment can be completed.

## Postman walkthrough

Use a bootstrapped user, app credential with mfa:enroll/mfa:verify/mfa:manage, Postman for HTTP request/error cases, and a browser virtual authenticator for successful WebAuthn ceremonies. No S01 callback capture is required.

1. Enroll TOTP and verify activation. Replay the accepted code and confirm rejection.
2. Confirm SMS refuses an unverified phone. Test delivery acknowledgment, expiry, wrong code, and replay.
3. Request passkey options and complete a browser ceremony. Use Postman to test malformed, expired, wrong app/RP/origin, and replay responses.
4. Enable MFA on a disposable app. Verify primary login returns only continuation data. Complete a factor and verify normal tokens are issued after session commit.
5. Consume a recovery code once. Test factor removal without step-up and removal of the last required factor.

## References

[Better Auth 2FA](https://better-auth.com/docs/plugins/2fa) · [Better Auth Passkey](https://better-auth.com/docs/plugins/passkey) · [W3C WebAuthn](https://www.w3.org/TR/webauthn-3/) · [SimpleWebAuthn server](https://simplewebauthn.dev/docs/packages/server) · [NIST restricted authenticators](https://pages.nist.gov/800-63-4/sp800-63b.html#restricted-authenticators)







