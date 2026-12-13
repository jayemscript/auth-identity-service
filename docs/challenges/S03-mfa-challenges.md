# S03 · Multi-factor authentication

**Status:** multi-method support and self-service TOTP recovery implemented; apply the forward migrations and verify each flow before production use.
**Dependencies:** S01 app-local identities and challenge controls; S02 shared session finalizer, passwordless sign-in, and device verification.

## Behavior

Each app-local account can enroll TOTP, SMS to a verified phone, and passkeys together. Passkey accounts may register more than one passkey credential. A single-use account-wide backup code is available while unused codes remain. Every fresh sign-in must complete one of the enrolled methods before the service creates a session. Refresh continues a session that has already passed MFA. Adding, replacing, or removing a method revokes that account's sessions in that app.

The service issues and verifies codes and tokens over REST. The consuming app renders the TOTP QR code, delivers SMS, and runs browser WebAuthn ceremonies. This service does not send email or SMS. The shared service key is rejected by `/v1` routes; use the app's `X-App-Id` and active `X-API-Key` credential.

The TOTP code uses Better Auth's OTP primitive, while enrollment state, factor verification, and token issuance stay in the Nest REST API. The full Better Auth 2FA plugin is not used because its session lifecycle is separate from this service's shared session finalizer, and this design requires two distinct codes before enabling TOTP.

### Sign-in behavior

Password login, passwordless completion, and device verification all use the shared session finalizer. If the account has MFA, primary authentication returns HTTP `202` with `data.code: "MFA_REQUIRED"`, an opaque five-minute `pendingToken`, `expiresAt`, and every enrolled method. `backup-code` appears only while at least one unused code remains. No normal session or device trust is created yet. The user chooses one method and submits its proof to the matching route. The same pending token, expiry, and attempt budget apply when switching methods. Only then does the service create a session and return the normal HTTP `201` token response.

| Method in `data.methods` | Completion endpoint | Required proof fields |
| --- | --- | --- |
| `totp` | `POST /v1/auth/mfa/complete/totp` | `code` |
| `sms` | `POST /v1/auth/mfa/complete/sms` | `challengeId`, `code` |
| `passkey` | `POST /v1/auth/mfa/complete/passkey` | `ceremonyId`, `assertion` |
| `backup-code` | `POST /v1/auth/mfa/complete/backup-code` | `code` |

Every completion body includes `pendingToken`. Include the original `deviceId` when the primary sign-in supplied one. The URL selects the method, so completion bodies do not include a `method` field. When all three factors and an unused recovery code are enrolled, `methods` is `['totp', 'sms', 'passkey', 'backup-code']`.

The continuation is bound to the app, account, credential version, primary sign-in method, and device ID when one was supplied. Verification rechecks account status, the selected login contact's verification, bans, lockout, IP policy, device policy, and credential version. It allows five invalid factor attempts. MFA verification is limited to five attempts per minute per app account and returns `429` with `Retry-After`. TOTP steps, backup codes, SMS challenges, WebAuthn ceremonies, and continuations are consumed once. Password reset, account recovery, and account unlock do not silently remove MFA.

## S03.1 · TOTP, backup codes, and devices

### TOTP enrollment

1. `POST /v1/mfa/totp/enroll` with `{ "password": "…" }` requires a matching app session created in the last ten minutes. Replacing an existing factor also requires that the session passed MFA in the last ten minutes. It returns HTTP `201` with `enrollmentId`, `otpauthUri`, and `expiresAt`. The app may render the URI as a QR code. The URI and setup secret are sensitive and should not be logged.
2. Submit `{ "enrollmentId": "…", "code": "123456" }` to `POST /v1/mfa/totp/confirm`. The first valid code returns HTTP `202` and `nextCodeAt`. Wait for a later 30-second TOTP period and send its code with the same enrollment and session.
3. The second valid code must come from a later step and differ from the first code. Confirmation returns HTTP `200` with ten one-time `backupCodes` on the account's first MFA enrollment. Adding or replacing TOTP after another factor is enabled returns `backupCodes: []` and preserves the existing account-wide backup set. TOTP becomes active in that transaction and existing account sessions are revoked.

Pending TOTP enrollment lasts ten minutes, is bound to the original session and credential version, and allows five attempts. TOTP secrets are encrypted with `MFA_TOTP_ENCRYPTION_KEY`, which must be 64 hexadecimal characters (32 random bytes). Accepted TOTP steps are stored to reject replay, including concurrent use.

### Sign-in and account management

Use `POST /v1/auth/mfa/complete/totp` with `{ "pendingToken": "…", "code": "123456" }` or `POST /v1/auth/mfa/complete/backup-code` with one unused backup code. The latter is an account-wide sign-in fallback, not an enrollment proof. Save backup codes when first shown; adding other methods preserves them. Regeneration replaces the set and shows new codes once.

- `GET /v1/mfa` returns `enabled`, all enrolled `methods`, the unused backup-code count, and the legacy `method` field. `method` is populated when one method is enrolled and `null` when multiple methods are active.
- `POST /v1/mfa/backup-codes/regenerate` and `POST /v1/mfa/disable` require the current password and a session whose MFA check occurred in the last ten minutes. Disabling removes the factor and codes, increments the credential version, and revokes sessions.
- `POST /v1/mfa/methods/{totp|sms|passkey}/remove` requires the current password and a session whose MFA check occurred in the last ten minutes. It removes the selected method and, for passkeys, all registered credentials. It returns remaining methods and `signInRequired: true`. It returns `409` if the method is absent or last; use `POST /v1/mfa/disable` to remove all methods and backup codes.
- Enrolling or replacing TOTP and SMS uses their normal enrollment routes. Confirmation adds or replaces only that method and leaves the other methods enabled. Passkey enrollment adds the method or adds another credential when passkeys are already enabled.
- `GET /v1/auth/trusted-devices?limit=20&offset=0` lists verified device records for the current account. Limit is 1–100; default is 20.
- `DELETE /v1/auth/trusted-devices/{deviceRecordId}` clears trust and revokes sessions attached to that device. Use the opaque record `id` from the list; it is distinct from the app-supplied `deviceId`.

Trusted-device status only skips S02's mailbox device check. It never skips MFA for a fresh sign-in. The default session limits and token lifetimes remain unchanged. Refresh does not repeat MFA, and MFA verification time/method are recorded on the session.

## S03.2 · Verified-phone SMS

`POST /v1/mfa/sms/enroll` accepts an E.164 `phoneNumber` and current `password`, under the same session and recent-MFA requirements as other factor changes. It returns HTTP `202` with an `enrollmentId`, six-digit `proof`, `recipientPhone`, and expiry. The consuming app backend sends the code. `POST /v1/mfa/sms/confirm` accepts that enrollment ID and code. First MFA enrollment returns ten backup codes. Adding or replacing SMS returns an empty `backupCodes` array and preserves the current recovery codes. Confirmation returns HTTP `200` and `signInRequired: true`.

Only a confirmed phone can be used for SMS MFA. A phone can be assigned to one account per app. This verified MFA phone is separate from `login_phone_number` used by phone-registration accounts; enrolling or changing the MFA factor does not change the login phone. The S03.2 sign-in issuer `POST /v1/auth/mfa/sms/issue` takes the pending token and returns the OTP and verified recipient phone to the app backend. The app sends the code, then submits `pendingToken`, `challengeId`, and `code` to `POST /v1/auth/mfa/complete/sms`. Codes expire within five minutes and within the pending continuation's lifetime. Resending rotates the code without resetting its attempt budget. The auth service has no SMS provider or delivery integration.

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

`POST /v1/mfa/passkey/options` returns registration options and a five-minute `ceremonyId`; the browser completes registration and posts its response to `POST /v1/mfa/passkey/confirm`. Confirmation requires user verification. First MFA enrollment returns backup codes. Adding passkeys alongside TOTP or SMS preserves the account's existing backup codes and returns an empty `backupCodes` array. Further passkey credentials can be added while passkey is enabled, with `signInRequired: false`. For sign-in, `POST /v1/auth/mfa/passkey/options` accepts the pending token and returns request options. Submit the resulting assertion, ceremony ID, and pending token to `POST /v1/auth/mfa/complete/passkey`.

The service stores credential IDs, public keys, counters, transports, device type, and backup state. It requires the configured RP ID and exact origin, requires user verification, advances credential counters atomically, and consumes ceremonies once. The authenticator keeps its private key, PIN, and biometric data. Postman can exercise HTTP contracts and error cases; a browser or virtual authenticator is needed for a successful ceremony.

## S03.4 · Self-service TOTP recovery by email

When a user cannot use TOTP or a backup code, a current password-based MFA continuation can request an OTP at the account's already verified email. The consuming app sends that OTP through its own mailer; Auth & Identity has no email sender. The recovery proof authorizes authenticator setup only and never issues an access token or session. Passwordless pending sign-ins, accounts without verified email, and accounts without active TOTP cannot use this path.

| Step | Endpoint | Request | Result |
| --- | --- | --- | --- |
| Issue | `POST /v1/challenges/totp-recovery` | `pendingToken` and the original `deviceId` when bound | `202` with `challengeId`, OTP `proof`, recipient, and expiry for trusted-backend delivery. |
| Verify | `POST /v1/challenges/totp-recovery/:challengeId/verify` | Same `pendingToken`, email `proof`, and bound `deviceId` | `200` with short-lived `recoveryId` and replacement `otpauthUri`. |
| Confirm | `POST /v1/mfa/totp/recovery/confirm` | `recoveryId`, TOTP `code`, and bound `deviceId` | First code gives `202`; a later valid code from another time step replaces the factor and returns new backup codes with `signInRequired: true`. |
| Notify | `GET /v1/mfa/totp/recovery/notifications` then `POST /v1/mfa/totp/recovery/notifications/:notificationId/ack` | App credential | Poll and acknowledge the owner notification after delivery. |

OTP proofs last at most five minutes and allow five attempts. Recovery setup lasts ten minutes and also allows five attempts. Reissue replaces the old OTP for that app and account. Pending sign-in attempts are shared with the original MFA continuation. The original authenticator and backup codes remain valid until the replacement confirmation transaction commits. That transaction rotates backup codes, increments credential version, revokes account sessions, invalidates trusted-device markers and pending sign-ins, records an audit entry, publishes `user.mfa.totp.recovered`, and queues an app-scoped notification. Other enrolled methods are preserved. Abandoned recovery leaves the original factor intact.

Use the [TOTP recovery API guide](../../web-app/src/app/docs/api/challenges/totp-recovery/page.tsx) for request and response examples and copyable cURL. In Postman, sign in with password, request the recovery code, copy `proof` into verify, scan the returned URI, confirm once, wait for a later 30-second TOTP step, confirm again, then sign in with the replacement factor. Include the same device ID on every step when the original continuation was device-bound. Check wrong app or device, expiry, replay, attempts, and that no recovery response contains session tokens.

## Storage and migrations

Apply the forward migrations in order; no rebootstrap is required:

1. `1764000000006-MfaTotpAndPendingSignins`: session MFA metadata; `auth.mfa_factors`, `auth.mfa_enrollments`, `auth.mfa_backup_codes`, and `auth.mfa_pending_signins`.
2. `1764000000007-MfaVerifiedPhone`: `identity.users.phone_verified_at` and `auth.mfa_phone_challenges`.
3. `1764000000008-MfaPasskeys`: `auth.mfa_passkey_credentials` and `auth.mfa_passkey_ceremonies`.
4. `1764000000009-MultipleMfaMethods`: replace the one-factor-per-account constraint with a unique app/account/method constraint. Apply the migration and deploy the matching backend together.
5. `1764000000010-PhoneRegistration`: existing phone-registration migration, which runs before recovery in the current chain.
6. `1764000000011-TotpRecovery`: allow the `totp-recovery` OTP purpose and add pending replacement-enrollment and notification tables. Preserve the migration chain and run `make run_migration` before deploying the recovery routes.

All factor/challenge rows are scoped to `(application_id, user_id)` with composite foreign keys. `auth.mfa_factors` enforces one row per method per app-local account. Pending enrollments, SMS challenges, WebAuthn ceremonies, and recovery enrollments have expiry indexes. Backup codes use a partial index for unused codes. Passkey IDs are unique per app. Scheduler cleanup removes expired enrollments, pending sign-ins, phone challenges, passkey ceremonies, and TOTP recovery enrollments. Existing factors, credentials, and backup codes are preserved by the forward migration. Existing users need no rebootstrap.

Proof/code values are returned only to the authenticated app backend and are not written to logs, audit records, or events. TOTP secrets are encrypted; backup and pending tokens are stored as keyed digests. Sensitive responses set `Cache-Control: no-store`. Missing cryptographic configuration or unavailable storage returns `503`; invalid, expired, exhausted, or replayed proofs return `400`; stale account state after valid proof returns `409`; authorization failures return `401` or `403`; rate limits return `429` with `Retry-After`.

## Verification

### Postman walkthrough

Use an existing bootstrap app credential and a disposable app-local account. Do not rebootstrap. In a Postman environment, set `baseUrl`, `appSlug`, `apiCredential` (`credential-id.secret`), and the signed-in account's `accessToken`. Add `X-App-Id`, `X-API-Key`, and `Content-Type: application/json` to requests. Add `Authorization: Bearer {{accessToken}}` to factor enrollment, confirmation, status, management, and trusted-device requests. Sign-in completion uses the app credential without a user access token.

1. Sign in with the account's password. Send `POST {{baseUrl}}/v1/mfa/totp/enroll` with `{"password":"<current-password>"}`. Add the returned `otpauthUri` to an authenticator app.
2. Send `POST {{baseUrl}}/v1/mfa/totp/confirm` twice with the enrollment ID and authenticator code. Wait for a later 30-second period between requests. Save the ten backup codes on the first factor confirmation. Existing sessions are revoked when a factor is added or replaced.
3. Add SMS with `/v1/mfa/sms/enroll` and `/v1/mfa/sms/confirm`. Since TOTP is already enabled, confirmation returns `backupCodes: []` and preserves the saved codes. Add a passkey through `/v1/mfa/passkey/options` and `/v1/mfa/passkey/confirm` in a browser. It also preserves the existing backup set.
4. Start a fresh sign-in for each method. Check that `methods` lists all three factors and backup codes. Complete separate sign-ins at `/v1/auth/mfa/complete/totp`, `/v1/auth/mfa/complete/sms`, `/v1/auth/mfa/complete/passkey`, and `/v1/auth/mfa/complete/backup-code`, using each sign-in's own pending token. Request SMS proof from `/v1/auth/mfa/sms/issue`, then submit its `proof` value as `code` with its `challengeId`. Passkeys need a browser or virtual authenticator for a valid assertion.
5. Remove SMS at `POST /v1/mfa/methods/sms/remove` with the current password and a recent MFA session. Confirm TOTP and passkey remain available. Try removing the last remaining method and confirm `409`. Then disable MFA and confirm all methods and codes are cleared.
6. Check `/v1/mfa`, `/v1/auth/trusted-devices`, and forget a device using its returned record ID.

Apply migrations before using the routes. An authenticator app is needed for TOTP codes, and a browser/virtual authenticator is needed for successful passkey ceremonies.

### Additional checks

1. Enroll TOTP, SMS, and passkey on the same account. Confirm each subsequent enrollment preserves the existing backup codes and adding methods revokes old sessions.
2. Verify `MFA_REQUIRED.methods` lists every active factor and includes backup-code only with an unused code. Complete sign-in with each method and with backup code.
3. Verify method-specific removal, last-method rejection, removal preserving other methods, disable clearing all methods, replacement, regeneration, and the ten-minute recent-MFA requirement.
4. Verify password, passwordless, trusted-device, and new-device sign-ins all stop at `MFA_REQUIRED`; confirm no session/device trust exists before successful factor completion. Check session cap, refresh continuity, lockout, and credential-version races.
5. Test SMS wrong code, expiry, reissue, and single use. Complete passkey registration and sign-in in a browser. Use Postman for bad origin, RP, user verification, expiry, wrong app, replay, and stale counter cases.
6. Race different valid completion methods against one pending token and confirm only one session is created. Confirm a factor change invalidates existing pending sign-ins. Confirm factor state, sessions, and devices in App A do not affect App B.

See the [TOTP page](../../web-app/src/app/docs/api/challenges/totp-enrollment/page.tsx), [SMS page](../../web-app/src/app/docs/api/challenges/sms-mfa/page.tsx), [passkey page](../../web-app/src/app/docs/api/challenges/passkeys/page.tsx), and [MFA sign-in page](../../web-app/src/app/docs/api/challenges/mfa-sign-in/page.tsx) for REST examples and copyable cURL.

## References

[S01 identity challenges](./S01-identity-challenges.md) · [S02 authentication challenges](./S02-authentication-challenges.md) · [Better Auth 2FA](https://better-auth.com/docs/plugins/2fa) · [Better Auth passkeys](https://better-auth.com/docs/plugins/passkey) · [SimpleWebAuthn server](https://simplewebauthn.dev/docs/packages/server) · [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238.html) · [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b.html)
