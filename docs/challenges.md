# Headless verification challenges

**Status: proposed design for review.** This document describes a future refactor of `src/modules/challenges`; it does not claim these flows are implemented.

## Goals and boundaries

Challenges let a user prove authority for a specific identity action, such as verifying an app grant or resetting a password. The service stays headless: apps call its server API, and a trusted delivery backend sends links or codes. The service does not render pages, send email, or own an app's business roles.

Every challenge is bound to its purpose, proof method, app, subject, expiry, and relevant account state. The app credential and its scopes authorize API calls; the challenge proof authorizes only the matching action. A proof is single-use and cannot be moved to another app or account.

## Typed challenge registry

Keep definitions in application code as typed constants and handlers. Do not use a database catalog to decide which challenge types or variables are valid. Each definition declares:

- a stable purpose and the proof methods it accepts;
- its lifetime and failed-attempt limit;
- issuance authorization and eligibility checks;
- the state that must still match when proof is completed; and
- a completion handler that runs with the challenge mutation in one transaction.

Keep **purpose** separate from **method**. For example, email verification is one purpose with `link` and `otp` methods. The methods use the same app-grant checks and completion handler. This avoids creating separate authorization rules for links and codes.

Use these initial definitions:

| Purpose | Methods | Lifetime | Failed attempts | Completion |
| --- | --- | --- | --- | --- |
| `email_verification` | `link`, `otp` | 60 minutes for links; 10 minutes for OTP | 5 per challenge | Set `email_verified_at` on the requesting app's grant. |
| `password_reset` | `link`, `otp` | 60 minutes for links; 10 minutes for OTP | 5 per challenge | Replace the password and revoke sessions across all apps. |
| `account_deletion` | `link` | 60 minutes | 5 per challenge | Soft-delete the shared identity after the required recent sign-in check. |
| `account_restoration` | `link` | 60 minutes | 5 per challenge | Restore the same identity and only the eligible requesting app's grant. |

OTP values are six-digit **strings**, so leading zeroes remain intact. Generate them with a cryptographically secure random source. Reject unsupported purpose/method combinations before creating an instance.

### Delivery and stored proof

The service generates the proof and sends a typed delivery request to an operator-configured, authenticated backend. That backend owns templates and message delivery. It may format optional display values such as `userName` and `appName`, but it must not choose the recipient, purpose, proof, or expiry.

The delivery payload is a discriminated type: it includes a recipient, app and challenge identifiers, purpose, method, expiry, and either a complete action link or an OTP string. Build links only from callback origins configured for the registered app (for example, an app-owned `challenge.callback_origins` policy). Never accept an arbitrary callback URL from the challenge request. The app's page receives the link and submits the proof to the service's completion endpoint.

Persist a keyed digest of the proof, not its plaintext. Bind the digest to the app ID, purpose, subject, expiry, and the account/credential version checked at issuance. Compare proof material safely and atomically. Do not put proofs or delivery payloads in application logs, audit records, or general domain events.

Keep the delivery payload encrypted on the challenge instance only until delivery is acknowledged, the challenge expires, or it is revoked or completed. Retry failed deliveries with the same delivery ID as an idempotency key. An authenticated 2xx response acknowledges delivery; then clear the encrypted payload. Use a separate delivery secret and encryption key, never an app credential or the shared service API key. A loopback-only capture receiver can implement the same contract for local Postman and cURL checks without a real email provider.

Challenge issue endpoints return an ID and expiry, never the link, OTP, or proof. The delivery backend is the only place a test operator can inspect the proof. Configure and authenticate it server-to-server; do not expose it as a public service endpoint.

### Persistence and migration

Keep `challenges.instances` as the only challenge table. Extend it as needed for method, state binding, delivery ID/status, retry scheduling, acknowledgement time, and encrypted delivery payload. Retain the existing proof digest, attempt counters, status, and timestamps where they fit the new model.

In one migration:

1. revoke unfinished legacy instances while preserving their rows, timestamps, and original type values;
2. drop the foreign key from instances to `challenges.catalog`; and
3. drop `challenges.catalog`.

Do not rewrite historical challenge type values. New instances are validated against the typed application registry. Add indexes for pending expiry scans and due delivery retries so the scheduler does not scan terminal history.

Issuance limits apply per subject and purpose across both proof methods, so switching from link to OTP does not reset the limit. Completion locks the instance and rechecks current eligibility before consuming proof. A successful proof and its account mutation commit together; two concurrent completions cannot both succeed. Failed attempts increment atomically and the fifth failure exhausts the instance.

Use the existing scheduler to mark expired instances and soft-archive terminal challenge rows with `deleted_at`. Proof completion must check `expires_at` itself; scheduled cleanup is not part of the security decision. Clear encrypted delivery material when the row expires, is revoked, is acknowledged, or completes.

## Email-verification ownership

Add an app policy such as `email_verification.mode`, with `external` as the default and `challenge` as the managed option. Defaulting to `external` preserves the existing `PUT /v1/registration/:userId/email-verification` endpoint and scoped inline `verifiedEmail` behavior. Apps opting into `challenge` must use an email-verification challenge for that grant; the scoped external confirmation path must not bypass the choice.

Keep `account.approval` as the sign-in policy. `auto_approve` allows sign-in without email proof. `email_verification` requires proof on that app's grant before issuing tokens. Preserve the existing `email_verification.required` fallback for apps that omit `account.approval`; an explicit approval value takes precedence. Verifying one grant never verifies another.

## Milestones

| Milestone | Capability | Rules |
| --- | --- | --- |
| 1 | Email verification by link or OTP | Requires an active grant in the calling app using managed verification. Marks only that app's grant verified. |
| 1 | Password reset by link or OTP | Only the configured identity app can issue it. The user needs an active, verified grant there. Completion replaces the password and invalidates sessions for every app. |
| 2 | Account deletion by link | Only the configured identity app can issue it. Require a recent sign-in in that app and fresh proof delivered to the account email. Completion soft-deletes the shared identity. |
| 2 | Account restoration by link | A previously registered app may restore its own grant only if it opted in and the grant was revoked by the user's deletion. Require fresh mailbox proof. |
| Later | Email change | Require recent sign-in and proof of the new address. Update shared identity email, clear verification on other grants, and revoke sessions. |
| Later | Sign-in OTP, magic link, MFA, and passkeys | Issue sessions only after the service's app-grant, approval, session, and factor checks pass. |

Workspace invitations, organization membership, and roles remain with consuming apps. They are not identity challenges.

## Account deletion and reuse

Reuse the existing `identity.users.deleted_at` column and add a deletion reason that distinguishes a user-requested deletion from scheduled cleanup. Only a user-requested deletion is eligible for restoration; an unused-account cleanup, scheduler archive, ordinary app-grant revocation, or unrelated identity conflict is not.

On confirmed deletion, in one transaction:

1. lock the user and recheck the recent sign-in and challenge proof;
2. set `deleted_at` and the user-requested deletion reason;
3. revoke every active app grant with a distinct account-deletion revocation reason;
4. revoke the user's sessions across all apps and invalidate pending challenges; and
5. append an audit record and queue a deletion event scoped to each affected app.

Keep the user and grant rows. Audit entries record the user ID, actor, and deletion time; they are append-only. Add `account.allow_reregistration`, default `false`, so each app opts in independently. App-access checks expose `account_deleted: true` and `deletedAt` only when that app has a grant revoked by account deletion. This remains true for a grant not yet restored even after another app has restored the shared identity. Do not report deletion details for users who never had a grant in the requesting app.

Registration may reuse an identity only through the restoration flow. It requires the same normalized email, a grant previously revoked by account deletion, the app's opt-in, and fresh proof delivered to the email already on the identity. Keep the user ID and grant ID. The first eligible app to restore the identity supplies a new password and reactivates only its own grant. A later app restoring its grant must independently prove mailbox access and provide the current password. Do not restore business roles or permissions; each consuming app decides those itself. Record every restoration in audit history and emit a scoped restoration event.

Normal registration and bootstrap keep matching soft-deleted identities reserved and report a conflict. They must not silently create a second identity or restore one outside the challenge flow.

## Later Better Auth adapters

Keep Better Auth and any plugin state behind the service API. Evaluate [2FA](https://better-auth.com/docs/plugins/2fa), [Magic Link](https://better-auth.com/docs/plugins/magic-link), and [Passkey](https://better-auth.com/docs/plugins/passkey) as later server adapters. Disable plugin-driven automatic signup where it would bypass service registration. The service issues its own tokens only after plugin factors and app policy checks succeed; preserve password sign-in where policy allows it.

Passkeys require the consuming app's browser or device to perform the WebAuthn ceremony. API request and response handling can still be inspected in Postman, but completing the real ceremony needs a browser or virtual authenticator fixture. Workspace invitations and app roles do not move into Better Auth plugins.
