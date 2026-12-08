# Headless identity challenges

Challenges are framework-independent REST workflows. The consuming app's trusted backend receives the proof in the issue response and owns delivery and any confirmation page. Postman can act as that trusted caller while testing. The service does not require a BFF, browser framework, email provider, or callback receiver.

## S01 identity challenges

S01 establishes the challenge engine and implements email verification, password reset, email and username changes, self-deletion, and eligible account recovery. Each proof exchanges once for a short-lived action token bound to one app-local account, purpose, target, account version, and original session where required.

The flow has three steps: **issue** prepares a challenge, **verify** exchanges its proof for an action token, and **apply** makes the requested change. “Challenge issuance accepted” means only that the request was accepted; “Challenge proof verified” means only that the proof matched. Account data changes during the apply step.

OTP digests and attempt counts live in PostgreSQL. Token proofs and one-use action tokens live as keyed digests in bounded process memory, so token methods require requests to reach the same running service instance and are lost on restart. Durable account, credential, audit, and event changes use PostgreSQL transactions and current account state checks. Legacy challenge history remains after old proof digests are cleared.

See the [S01 specification](challenges/S01-identity-challenges.md) for API contracts, business rules, data model, migration, policy setup, and the complete Postman walkthrough.

## S02 authentication challenges

S02 adds passwordless sign-in by email OTP or token proof and an optional new-device check after password verification. Both use the S01 challenge engine and the Auth session finalizer. The app owns proof delivery and any link it builds. Postman can run issue, verify, and complete without an app workflow.

Browse the [passwordless sign-in page](../web-app/src/app/docs/api/challenges/passwordless-login/page.tsx) and [new-device verification page](../web-app/src/app/docs/api/challenges/device-verification/page.tsx) for copyable cURL requests. See the [S02 specification](challenges/S02-authentication-challenges.md) for the complete contract, migrations, and verification walkthrough.

## S03 multi-factor authentication

S03 adds TOTP with two-code enrollment, single-use backup codes, verified-phone SMS, app-configured passkeys, and trusted-device management. Every fresh sign-in completes the enrolled factor before a session is issued. The app backend delivers SMS proofs; the identity service has no messaging provider. Refresh continues a session that already passed MFA.

Browse the [authenticator setup](../web-app/src/app/docs/api/challenges/totp-enrollment/page.tsx), [SMS MFA](../web-app/src/app/docs/api/challenges/sms-mfa/page.tsx), [passkeys](../web-app/src/app/docs/api/challenges/passkeys/page.tsx), [MFA sign-in](../web-app/src/app/docs/api/challenges/mfa-sign-in/page.tsx), [MFA management](../web-app/src/app/docs/api/challenges/mfa-management/page.tsx), and [trusted devices](../web-app/src/app/docs/api/challenges/trusted-devices/page.tsx) pages for REST contracts and cURL examples. See the [S03 specification](challenges/S03-mfa-challenges.md) for storage, migrations, and the verification walkthrough.

## Invitation verification

S04 adds one generic invitation challenge. It proves that the invited person controls the email address attached to one invitation in one app. Verification returns the recipient email and invitation ID directly. The consuming app owns invite records, links, delivery, registration or sign-in, and any access or membership it grants.

See the [Invitation verification API page](../web-app/src/app/docs/api/challenges/invitation/page.tsx) for the two REST requests and Postman walkthrough, and the [S04 specification](challenges/S04-invitation-challenges.md) for the service boundary and storage behavior.

## Later implementation sessions

- [S05 security alerts](challenges/S05-security-alerts.md)

S05 builds on the completed challenge engine and is reviewed and verified separately.
