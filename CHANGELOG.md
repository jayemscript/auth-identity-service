# Changelog

## v1.0.11 — Invitation email verification

- Added a token-only invitation challenge that verifies control of the email address for one invitation in one app.
- Added `POST /v1/challenges/invitation` and `POST /v1/challenges/invitation/:challengeId/verify`. Verification returns the invitation ID, normalized recipient email, and verification time directly.
- Bound proofs to the app, invitation ID, and email; proofs expire after 15 minutes, allow five attempts, and are consumed once. Reissuing affects only the matching app invitation.
- Kept invitation records, link creation, email delivery, registration or sign-in, and membership decisions in the consuming app. No database migration or messaging integration is required.
- Added the S04 specification and a paginated API reference page with cURL and Postman walkthroughs.

## v1.0.10 — Phone registration and sign-in

- Added phone registration with `POST /v1/registration/phone/issue` and `/phone/complete`. Signup codes are stored as keyed digests, expire after five minutes, allow five attempts, and are consumed in the account-creation transaction.
- Added app-local verified login phones. Phone accounts sign in through the existing `POST /v1/auth/login` using the E.164 phone number or username; email accounts continue using email or username.
- Kept login phone data separate from profile and SMS MFA phone data. Phone signup does not require an email.
- Updated login, session creation, refresh, token verification, and session guards to check the account's selected verified sign-in contact.
- Added cleanup for expired phone-registration challenges and updated registration, authentication, MFA, and database documentation.

## v1.0.9 — Multi-factor authentication

- Added TOTP, SMS, and passkeys as MFA methods. Accounts can enroll multiple methods together and choose one for each sign-in.
- Added single-use backup codes, MFA management, and trusted-device management.
- Require enrolled MFA before creating a session across password, passwordless, and device-verification sign-in flows.
- Kept delivery and browser flows with the consuming app. The service does not send SMS or email and does not handle authenticator PINs or biometrics.

## v1.0.8 — Passwordless sign-in

- Added email OTP and magic-link token sign-in through the REST challenge engine.
- Added optional new-device verification after password sign-in.
- Reused the standard session creation rules and MFA checks for passwordless and device-verification sign-in.
- Returned proofs to the trusted app backend for delivery; no email sender or messaging module was added.

## v1.0.7

- Implemented all six S01 identity challenges: email verification, password reset, email change, username change, account deletion, and account recovery.
- Added OTP and token proof flows where supported. The service returns proofs to the caller and does not send email or SMS or build links.
- Simplified identity and sessions around app-local accounts. Matching emails and usernames in different apps belong to separate accounts, and account changes and sessions stay isolated per app.
- Removed per-app policy entries and per-credential operation scopes. App credentials authorize requests for their app; IP and email-domain security rules remain separate.
- Standardized session defaults: 15-minute access tokens, a 7-day idle lifetime, a 30-day hard lifetime, and at most three active sessions per account.
- Login now reports a deleted account and its deletion time after the submitted password is verified; it does not create a session.

## v1.0.6

- Unified account creation at `POST /v1/registration`.
- Added first-login tracking and soft-delete cleanup for unused accounts and retained records.
- Added API, FAQ, package stack, and scheduled-run documentation.
- Added an early-development notice and service version badge.
- Documented regular production credential rotation.
