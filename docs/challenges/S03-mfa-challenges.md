# S03 · Multi-factor authentication

**Status:** implementation complete; migration and manual verification remain.
**Dependencies:** S01 app-local identities and challenge controls; S02 shared session finalizer, passwordless sign-in, and device verification.

## Behavior

Each app-local account can enroll one active MFA method: TOTP, SMS to a verified phone, or passkey. Passkey accounts may register more than one passkey credential. A single-use backup code is available as a recovery option for the active method. Every fresh sign-in must complete MFA before the service creates a session. Refresh continues a session that has already passed MFA. Disabling or replacing MFA revokes that account's sessions in that app.

The service issues and verifies codes and tokens over REST. The consuming app renders the TOTP QR code, delivers SMS, and runs browser WebAuthn ceremonies. This service does not send email or SMS. The shared service key is rejected by `/v1` routes; use the app's `X-App-Id` and active `X-API-Key` credential.

The TOTP code uses Better Auth's OTP primitive, while enrollment state, factor verification, and token issuance stay in the Nest REST API. The full Better Auth 2FA plugin is not used because its session lifecycle is separate from this service's shared session finalizer, and this design requires two distinct codes before enabling TOTP.

### Sign-in behavior

Password login, passwordless completion, and device verification all use the shared session finalizer. If the account has MFA, primary authentication returns HTTP `202` with `data.code: "MFA_REQUIRED"`, an opaque five-minute `pendingToken`, `expiresAt`, and the available `methods`. No normal session or device trust is created yet. Submit the factor proof to `POST /v1/auth/mfa/complete`; only then does the service create the session and return the normal HTTP `201` token response.

The continuation is bound to the app, account, credential version, primary sign-in method, and device ID when one was supplied. Verification rechecks account status, email verification, bans, lockout, IP policy, device policy, and credential version. It allows five invalid factor attempts. MFA verification is limited to five attempts per minute per app account and returns `429` with `Retry-After`. TOTP steps, backup codes, SMS challenges, WebAuthn ceremonies, and continuations are consumed once. Password reset, account recovery, and account unlock do not silently remove MFA.

## S03.1 · TOTP, backup codes, and devices

### TOTP enrollment

1. `POST /v1/mfa/totp/enroll` with `{ "password": "…" }` requires a matching app session created in the last ten minutes. Replacing an existing factor also requires that the session passed MFA in the last ten minutes. It returns HTTP `201` with `enrollmentId`, `otpauthUri`, and `expiresAt`. The app may render the URI as a QR code. The URI and setup secret are sensitive and should not be logged.
2. Submit `{ "enrollmentId": "…", "code": "123456" }` to `POST /v1/mfa/totp/confirm`. The first valid code returns HTTP `202` and `nextCodeAt`. Wait for a later 30-second TOTP period and send its code with the same enrollment and session.
3. The second valid code must come from a later step and differ from the first code. Confirmation returns HTTP `200` with ten one-time `backupCodes` and `signInRequired: true`. MFA becomes active in that transaction and existing account sessions are revoked. A replacement factor remains pending until this confirmation succeeds; the old factor stays active until then.

Pending TOTP enrollment lasts ten minutes, is bound to the original session and credential version, and allows five attempts. TOTP secrets are encrypted with `MFA_TOTP_ENCRYPTION_KEY`, which must be 64 hexadecimal characters (32 random bytes). Accepted TOTP steps are stored to reject replay, including concurrent use.

### Sign-in and account management

Use `POST /v1/auth/mfa/complete` with `{ "pendingToken": "…", "method": "totp", "code": "123456" }` or `method: "backup-code"` with one unused backup code. The latter is a sign-in fallback, not an enrollment proof. Save backup codes when shown; regeneration replaces all unused codes and shows the new set once.

- `GET /v1/mfa` returns whether MFA is enabled, the active method, and the unused backup-code count.
- `POST /v1/mfa/backup-codes/regenerate` and `POST /v1/mfa/disable` require the current password and a session whose MFA check occurred in the last ten minutes. Disabling removes the factor and codes, increments the credential version, and revokes sessions.
- Enrolling a replacement method uses that method's normal enrollment routes. Existing MFA stays active until the new method is confirmed.
- `GET /v1/auth/trusted-devices?limit=20&offset=0` lists verified device records for the current account. Limit is 1–100; default is 20.
- `DELETE /v1/auth/trusted-devices/{deviceRecordId}` clears trust and revokes sessions attached to that device. Use the opaque record `id` from the list; it is distinct from the app-supplied `deviceId`.

Trusted-device status only skips S02's mailbox device check. It never skips MFA for a fresh sign-in. The default session limits and token lifetimes remain unchanged. Refresh does not repeat MFA, and MFA verification time/method are recorded on the session.

## S03.2 · Verified-phone SMS

`POST /v1/mfa/sms/enroll` accepts an E.164 `phoneNumber` and current `password`, under the same session and recent-MFA requirements as TOTP enrollment. It returns HTTP `202` with an `enrollmentId`, six-digit `proof`, `recipientPhone`, and expiry. The consuming app backend sends the code. `POST /v1/mfa/sms/confirm` accepts that enrollment ID and code; success returns HTTP `200` with the one-time backup codes and `signInRequired: true`.

Only a confirmed phone can become the active SMS method. A phone can be assigned to one account per app. The S03.2 sign-in issuer `POST /v1/auth/mfa/sms/issue` takes the pending token and returns the OTP and verified recipient phone to the app backend. The app sends the code, then submits `method: "sms"`, `challengeId`, and `code` to the shared MFA completion route. Codes expire within five minutes and within the pending continuation's lifetime. Resending rotates the code without resetting its attempt budget. The auth service has no SMS provider or delivery integration.

## S03.3 · Passkeys

The deployment sets `MFA_PASSKEY_APPS_CONFIG` to JSON keyed by app slug, with each app's RP ID and exact allowed browser origins. Example:

```json
{
  "merchant": {
    "rpId": "merchant.example.test",
    "origins": ["https://merchant.example.test"]
  }
}
```

`POST /v1/mfa/passkey/options` returns registration options and a five-minute `ceremonyId`; the browser completes registration and posts its response to `POST /v1/mfa/passkey/confirm`. Confirmation requires user verification. The first passkey activates the method and returns backup codes; additional passkeys can be added while passkey MFA is active without replacing the backup set. For sign-in, `POST /v1/auth/mfa/passkey/options` accepts the pending token and returns request options. Submit the resulting assertion, ceremony ID, and pending token to `/v1/auth/mfa/complete` with `method: "passkey"`.

The service stores credential IDs, public keys, counters, transports, device type, and backup state. It requires the configured RP ID and exact origin, requires user verification, advances credential counters atomically, and consumes ceremonies once. The authenticator keeps its private key, PIN, and biometric data. Postman can exercise HTTP contracts and error cases; a browser or virtual authenticator is needed for a successful ceremony.

## Storage and migrations

Apply the forward migrations in order; no rebootstrap is required:

1. `1764000000006-MfaTotpAndPendingSignins`: session MFA metadata; `auth.mfa_factors`, `auth.mfa_enrollments`, `auth.mfa_backup_codes`, and `auth.mfa_pending_signins`.
2. `1764000000007-MfaVerifiedPhone`: `identity.users.phone_verified_at` and `auth.mfa_phone_challenges`.
3. `1764000000008-MfaPasskeys`: `auth.mfa_passkey_credentials` and `auth.mfa_passkey_ceremonies`.

All factor/challenge rows are scoped to `(application_id, user_id)` with composite foreign keys. `auth.mfa_factors` enforces one factor per app-local account. Pending enrollments, SMS challenges, and WebAuthn ceremonies have expiry indexes. Backup codes use a partial index for unused codes. Passkey IDs are unique per app. Scheduler cleanup removes expired enrollments, pending sign-ins, phone challenges, and ceremonies. Existing users start unenrolled.

Proof/code values are returned only to the authenticated app backend and are not written to logs, audit records, or events. TOTP secrets are encrypted; backup and pending tokens are stored as keyed digests. Sensitive responses set `Cache-Control: no-store`. Missing cryptographic configuration or unavailable storage returns `503`; invalid, expired, exhausted, or replayed proofs return `400`; stale account state after valid proof returns `409`; authorization failures return `401` or `403`; rate limits return `429` with `Retry-After`.

## Verification

### Postman walkthrough

Use an existing bootstrap app credential and a disposable app-local account. Do not rebootstrap. In a Postman environment, set `baseUrl`, `appSlug`, `apiCredential` (`credential-id.secret`), and the signed-in account's `accessToken`. Add `X-App-Id`, `X-API-Key`, and `Content-Type: application/json` to requests. Add `Authorization: Bearer {{accessToken}}` to factor enrollment, confirmation, status, management, and trusted-device requests. Sign-in completion uses the app credential without a user access token.

1. Sign in with the account's password. Send `POST {{baseUrl}}/v1/mfa/totp/enroll` with `{"password":"<current-password>"}`. Add the returned `otpauthUri` to an authenticator app.
2. Send `POST {{baseUrl}}/v1/mfa/totp/confirm` twice with the enrollment ID and the authenticator code. Wait for the next 30-second period between requests. Save the ten backup codes from the second response. Existing sessions are revoked when the factor activates.
3. Sign in again. The `202 MFA_REQUIRED` response contains `pendingToken`. Send it and the current TOTP to `POST {{baseUrl}}/v1/auth/mfa/complete`; the response contains the usual session tokens. Use `method: "backup-code"` with one saved code to test the recovery alternative.
4. For SMS, call `/v1/mfa/sms/enroll` with the current password and an E.164 phone number. The returned proof is visible in Postman for testing; no email/SMS provider is needed by this service. Confirm it at `/v1/mfa/sms/confirm`. Start a new sign-in, call `/v1/auth/mfa/sms/issue` with its pending token, then complete MFA using the returned challenge ID and proof. The app backend would deliver that same proof in production.
5. For passkeys, Postman can inspect options and test invalid or expired ceremonies. Complete successful registration and sign-in with a browser or virtual authenticator using the configured app origin.
6. Check `/v1/mfa`, `/v1/auth/trusted-devices`, and then forget a device using its returned record ID.

Apply migrations before using the routes. An authenticator app is needed for TOTP codes, and a browser/virtual authenticator is needed for successful passkey ceremonies.

### Additional checks

1. Enroll TOTP using two codes from different periods; check that the first confirmation does not activate MFA and that activation revokes old sessions.
2. Verify TOTP replay rejection, backup-code one-use, replacement, regeneration, disable, and the ten-minute recent-MFA requirement.
3. Verify password, passwordless, trusted-device, and new-device sign-ins all stop at `MFA_REQUIRED`; confirm no session/device trust exists before successful factor completion. Check session cap, refresh continuity, lockout, and credential-version races.
4. Enroll and verify a phone, test SMS wrong code/expiry/reissue and single use, and confirm the app backend receives the proof without a service-side sender.
5. Complete passkey registration and sign-in in a browser. Use Postman for bad origin, RP, user verification, expiry, wrong app, replay, and stale counter cases.
6. Confirm factor state, sessions, and devices in App A do not affect the same person's independent account in App B.

See the [TOTP page](../../web-app/src/app/docs/api/challenges/totp-enrollment/page.tsx), [SMS page](../../web-app/src/app/docs/api/challenges/sms-mfa/page.tsx), [passkey page](../../web-app/src/app/docs/api/challenges/passkeys/page.tsx), and [MFA sign-in page](../../web-app/src/app/docs/api/challenges/mfa-sign-in/page.tsx) for REST examples and copyable cURL.

## References

[S01 identity challenges](./S01-identity-challenges.md) · [S02 authentication challenges](./S02-authentication-challenges.md) · [Better Auth 2FA](https://better-auth.com/docs/plugins/2fa) · [Better Auth passkeys](https://better-auth.com/docs/plugins/passkey) · [SimpleWebAuthn server](https://simplewebauthn.dev/docs/packages/server) · [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238.html) · [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html)
