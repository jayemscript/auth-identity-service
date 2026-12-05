# Changelog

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
