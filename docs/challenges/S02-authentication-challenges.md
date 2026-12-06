# S02 · Passwordless sign-in and new-device verification

**Status:** implementation and focused unit tests complete; migration and Postman verification pending.

S02 adds email OTP sign-in, app-built magic links, and an optional mailbox check after a correct password on an unverified device. Accounts stay local to the app selected by `X-App-Id`. No registration, account linking, SSO, or message delivery is part of these flows.

## Current behavior and proposed behavior

| Area | Before S02 | With S02 |
| --- | --- | --- |
| Password sign-in | `POST /v1/auth/login` verifies the password and creates a session. | Same behavior and response. The password and session steps are now reusable by S02. |
| Devices | Password login records a device observation. An observation alone does not prove mailbox access. | Apps can use `POST /v1/auth/device-verification` to require mailbox proof unless that device was verified for the current credential version. |
| Passwordless sign-in | Not available. | Existing active verified account can sign in with an OTP or token proof. |
| Delivery | The identity service returns proof to the trusted app caller for S01 challenges. | The app still owns delivery and builds any link. Postman can complete the entire flow directly. |

## Dependencies and boundaries

- S01 challenge engine: `ChallengeIssueService`, `ChallengeVerificationService`, OTP repository, process memory proof/action store, `CHALLENGE_SECRET`, and the shared rate limiter.
- S01 login safeguards: per-app account failure counter, temporary lockouts, trusted IP rules, credential version, fixed session policy, and app-local users.
- Auth owns password verification and the shared session finalizer. Challenges owns the new routes and calls those exported Auth services; this keeps the Nest module dependency one-way.
- All routes require the active app credential in `X-API-Key` and its matching slug in `X-App-Id`. The service key is rejected. No signed-in user session is required.
- Apps choose whether to expose passwordless login or the device-check route. Existing `/v1/auth/login` remains available to trusted app backends.
- The identity service does not send messages or create links. It returns proof to the trusted caller, which may deliver it or use it in a Postman request.

## REST contract

### Passwordless email OTP

`POST /v1/auth/passwordless/email-otp`

```json
{ "email": "sam@example.com", "deviceId": "device_12345678901234567890" }
```

`deviceId` is optional and must contain 22–128 base64url characters. If supplied, send the same value to verify and complete. If omitted, a token link can be completed on another device.

Eligible response, HTTP `202`:

```json
{
  "message": "Challenge request accepted. Continue with proof verification when a proof is returned.",
  "data": {
    "challengeId": "otp-challenge-id",
    "method": "otp",
    "expiresAt": "<ISO date-time>",
    "proof": "123456",
    "recipientEmail": "sam@example.com"
  }
}
```

An otherwise eligible account with an unverified email receives `403 Forbidden` with `Verify your email address before requesting passwordless sign-in.` Verify the account with the S01 email-verification flow, then issue a new passwordless challenge. A matching soft-deleted account receives `403 Forbidden` with code `ACCOUNT_DELETED` and its ISO `deletedAt` timestamp, matching password-login behavior. Unknown, locked, inactive, banned, and otherwise ineligible addresses retain the opaque `202` response with `proof` and `recipientEmail` set to `null`.

### Passwordless token link

`POST /v1/auth/passwordless/magic-link`

```json
{ "email": "sam@example.com" }
```

The response has the same envelope and fields as OTP issuance. Its `method` is `token`, and `proof` is an opaque random value. The app constructs its own link; the identity service never receives a proof in a URL.

### Verify passwordless proof

`POST /v1/auth/passwordless/:challengeId/verify`

```json
{ "proof": "123456", "deviceId": "device_12345678901234567890" }
```

Omit `deviceId` if it was omitted at issue. Success returns HTTP `200` with a short-lived `actionToken`; no session exists yet.

### Complete passwordless sign-in

`POST /v1/auth/passwordless/:challengeId/complete`

```json
{ "actionToken": "replace-with-action-token", "deviceId": "device_12345678901234567890" }
```

Success returns HTTP `201` with the standard Auth session token response. Omit `deviceId` only when it was omitted at issue. The action token is consumed before session creation; after an uncertain or failed completion, request a fresh challenge.

### Start password sign-in with a device check

`POST /v1/auth/device-verification`

```json
{
  "identifier": "sam@example.com",
  "password": "replace-with-password",
  "deviceId": "device_12345678901234567890",
  "method": "otp"
}
```

`method` accepts `otp` or `token` and defaults to `otp`. A correct password from a device already verified at the current credential version returns HTTP `201` with the normal session response. A correct password from any other device returns HTTP `202` with challenge metadata and no session token.

The route uses the same 30-per-minute app-and-source-IP bucket and account password-failure counter as `/v1/auth/login`. Challenge issue is limited to five requests per app account per minute.

### Verify and complete a device challenge

`POST /v1/auth/device-verification/:challengeId/verify`

```json
{ "proof": "123456", "deviceId": "device_12345678901234567890" }
```

Success returns HTTP `200` with an action token and expiry. No session or verified-device marker is written yet.

`POST /v1/auth/device-verification/:challengeId/complete`

```json
{ "actionToken": "replace-with-action-token", "deviceId": "device_12345678901234567890" }
```

Success returns HTTP `201` with the normal session response. In one transaction, the service rechecks the app, account, email, credential version, lockout, and IP rules; records device verification for that credential version; creates the session; enforces the session cap; and writes the existing audit/outbox records.

## Shared rules and storage

- Passwordless login requires an existing active account and verified mailbox in the selected app. It does not register accounts or link same-person accounts in other apps.
- Any active S01 temporary lock blocks password login, passwordless completion, and device-check completion. The generic `401` remains the same for active locks and bad credentials. Locks expire or can be cleared by S01 account-unlock/password-reset flows.
- Challenge issue is capped at five requests per minute per app and normalized email for passwordless, or per app account for device checks. Both methods share the same purpose and limit; reissue invalidates unused OTPs, proof tokens, and action tokens for that account/purpose.
- OTP proofs are six-digit strings, expire after five minutes, allow five attempts, and store their keyed digest in PostgreSQL. OTP rows keep the existing unique key `(application_id, purpose, user_id)` and expiry index.
- Token proofs live for 15 minutes in bounded process memory. Action tokens live for up to five minutes and never past the proof expiry. Process restart clears token proofs and all action tokens; OTPs remain verifiable until expiry, but an action token returned after OTP verification does not survive a restart.
- Run S02 on one service instance. The issue, verify, and complete calls must reach that instance: challenge serialization and token/action storage are process-local, so multiple replicas could fail to invalidate each other's outstanding challenges. A token proof also disappears if its instance restarts. After a restart or uncertain completion, issue a fresh challenge.
- `security.user_devices.verified_credential_version` is nullable. Existing device rows are observations and are not backfilled as trusted. Password reset increments the version and makes previously verified devices untrusted until they complete the device check again.
- `deviceId` is transformed into the existing app/user HMAC digest before it is bound to challenge storage. The raw ID and proof are not written to OTP operation data, URLs, audit records, events, or logs.
- S02 proof, action, and session responses use `Cache-Control: no-store`. A valid proof/action is single-use. If completion fails after claim or its result is uncertain, the caller requests a new challenge.
- Passwordless mailbox proof is a primary sign-in method. It is not an additional MFA factor and does not claim NIST out-of-band assurance. MFA and passkeys remain S03.

## Durable changes and migration order

No new table is added.

1. `1764000000004-PasswordlessLoginChallenge` extends `chk_otp_challenges_purpose` with `passwordless-login`.
2. `1764000000005-DeviceVerificationChallenge` extends that constraint with `device-verification` and adds nullable `security.user_devices.verified_credential_version bigint`.

Run both after `1764000000003-RemoveEventCatalog` using the existing migration command. Existing device observations and OTP records are preserved. No rebootstrap is needed.

```mermaid
erDiagram
  APPLICATION ||--o{ LOCAL_USER : owns
  LOCAL_USER ||--o{ SESSION : opens
  LOCAL_USER ||--o{ OTP_CHALLENGE : receives
  LOCAL_USER ||--o{ USER_DEVICE : observes
  APPLICATION ||--o{ USER_DEVICE : scopes
  APPLICATION ||--o{ SESSION : scopes
  APPLICATION ||--o{ OTP_CHALLENGE : scopes
  LOCAL_USER {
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
  OTP_CHALLENGE {
    text challenge_id PK
    text user_id FK
    uuid application_id FK
    text purpose
    text proof_digest
    jsonb operation_data
    timestamptz expires_at
  }
  USER_DEVICE {
    uuid id PK
    text user_id FK
    uuid application_id FK
    bytea device_hash
    bigint verified_credential_version
    timestamptz last_seen_at
  }
```

## Postman verification walkthrough

Use an existing verified bootstrap user, matching app slug, and active credential. No BFF, client app, email provider, callback, or test-only route is needed. Postman can read `proof` from the issue response, paste it into verify, then pass `actionToken` to complete.

1. Issue OTP and token challenges for a verified email. Confirm an otherwise eligible unverified account receives `403`, a matching soft-deleted account receives `403` with `ACCOUNT_DELETED` and `deletedAt`, and an unknown, locked, inactive, or banned address retains the opaque `202` response with `proof: null` and `recipientEmail: null`.
2. Verify a valid OTP/token, complete it, confirm one session/token pair, then replay verify and complete and confirm both fail.
3. Repeat with `deviceId` supplied; try a different device at verify and complete, then retry with the original. Confirm wrong-device attempts do not consume the correct proof/action.
4. Omit `deviceId` for a magic link and complete without it. Confirm that this path does not mark any device verified.
5. Call device verification with a wrong password and verify no session or device row is written. Call with a correct password on a never-seen device and verify the `202` challenge has no session. Verify and complete; confirm `201` and a current credential-version marker.
6. Call the device route again with the same password and device; confirm direct `201`. Create only an observed device with the regular login route and confirm that it still gets a `202` device challenge.
7. Exercise OTP replay/expiry, token restart behavior, reissue across OTP and token, wrong app credential, account lock, password reset between issue and completion, concurrent completion, and four-session eviction parity.
8. Confirm ordinary `/v1/auth/login`, refresh, revocation, account lockout, and password-reset behavior remain unchanged.

## References

[S01 identity challenges](./S01-identity-challenges.md) · [Auth API](../../web-app/src/app/docs/api/auth/page.tsx) · [Passwordless API](../../web-app/src/app/docs/api/challenges/passwordless-login/page.tsx) · [Device verification API](../../web-app/src/app/docs/api/challenges/device-verification/page.tsx) · [Better Auth Email OTP](https://better-auth.com/docs/plugins/email-otp) · [Better Auth Magic Link](https://better-auth.com/docs/plugins/magic-link) · [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html#out-of-band-authenticators)
