# S03 · Multi-factor authentication

**Status:** proposed follow-on; depends on S01 and S02.

## Scope

Add TOTP, OTP to a separately verified phone, app-scoped passkeys using the installed SimpleWebAuthn server package, and single-use recovery codes. A user account and every enrolled factor belong to one app. Same-person accounts in another app have separate factors.

PIN and biometric checks stay on the user's authenticator during WebAuthn verification. The service stores public credential material and signed results, never a fingerprint template, face image, or device unlock PIN.

The API can enroll and verify factors for any app-local user. The consuming app decides where it requires MFA in its login flow. This design adds no app policy table or per-credential scopes.

## API contract

All requests use the app credential and X-App-Id that own the local account. The shared service key is not accepted on /v1.

| Route | Input and outcome |
| --- | --- |
| POST /v1/mfa/enrollment/totp | Recent session and reauthentication; returns enrollment secret once |
| POST /v1/mfa/enrollment/totp/complete | Initial code; factor activates after valid verification |
| POST /v1/mfa/enrollment/sms | Recent session and verified phone; app receives OTP proof to deliver |
| POST /v1/mfa/enrollment/passkey/options | Recent session; returns WebAuthn creation options |
| POST /v1/mfa/enrollment/passkey/complete | Ceremony ID and registration response |
| POST /v1/mfa/challenge | Pending primary-login continuation and factor type |
| POST /v1/mfa/challenge/{challengeId}/verify | Code, assertion, or recovery code |
| DELETE /v1/mfa/factors/{factorId} | Recent session and existing factor verification where available |

Return factor secrets and recovery codes once. Use generic proof errors, 400 for malformed input, 401 for invalid proof/session, 403 for wrong app or account state, 409 when removing the final factor needed by a pending login, 429 with Retry-After, and 503 when storage is unavailable.

## Business rules

- Encrypt pending and active TOTP secrets with an operator-managed key. Activate enrollment only after a valid code. Store accepted time step and reject replay.
- SMS OTP is sent by the consuming app using the proof returned in the issue response. This service has no SMS or email sender. A phone is eligible only after ownership verification; changing the number requires fresh proof.
- Bind WebAuthn ceremonies to app, local user, operation, expiry, and session or pending-login continuation. Verify RP ID and exact origin. Reject expired, replayed, duplicate, wrong-app, and wrong-user ceremonies.
- Store recovery codes as keyed digests, return them once, and consume each atomically.
- Factor enrollment, replacement, and removal require a recent session and an existing factor when one exists. An app can require a factor before completing login, but the service never issues a normal session until its required factor flow succeeds.
- Password reset and account recovery do not remove enrolled factors. Lost-factor recovery is separate and mailbox proof alone does not become MFA proof.

## ERD

~~~mermaid
erDiagram
  APPLICATION ||--o{ USER : owns
  USER ||--o{ MFA_FACTOR : enrolls
  USER ||--o{ MFA_RECOVERY_CODE : owns
  USER ||--o{ SESSION : opens
  APPLICATION ||--o{ SESSION : scopes
  USER {
    text id PK
    uuid application_id FK
    text phone_number
    timestamptz phone_verified_at
  }
  MFA_FACTOR {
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
  MFA_RECOVERY_CODE {
    uuid id PK
    text user_id FK
    uuid application_id FK
    bytea code_digest
    timestamptz consumed_at
  }
~~~

## Constraints and migration

Add phone_verified_at to the app-local user and normalized factor/recovery-code tables. Use a composite FK to the app-local user. Require a unique passkey credential ID, factor-type and status checks, indexes for active factors by app/user, and an index for unused recovery codes. Store encrypted TOTP secret, WebAuthn public key and counter, and keyed code digests. Do not add application policy entries or app credential scopes.

## Verification walkthrough

Use a Postman app credential for HTTP contracts and error cases. A browser with a virtual authenticator is needed for a successful WebAuthn ceremony.

1. Enroll TOTP, activate it with a valid code, then replay the accepted code.
2. Confirm SMS refuses an unverified phone; test wrong code, expiry, and replay with Postman.
3. Complete a passkey ceremony in the browser; use Postman for malformed, expired, wrong-app, and replay cases.
4. Require a factor in the consuming app's login flow and verify the service issues no session before factor completion.
5. Consume a recovery code once and verify a second use fails.

## References

[S01 identity challenges](./S01-identity-challenges.md) · [S02 authentication challenges](./S02-authentication-challenges.md) · [Better Auth 2FA](https://better-auth.com/docs/plugins/2fa) · [Better Auth Passkey](https://better-auth.com/docs/plugins/passkey) · [W3C WebAuthn](https://www.w3.org/TR/webauthn-3/) · [NIST restricted authenticators](https://pages.nist.gov/800-63-4/sp800-63b.html#restricted-authenticators)
