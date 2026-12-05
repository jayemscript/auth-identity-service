# Service overview

## Service boundary

Run one REST authentication service and PostgreSQL database for any number of registered apps. Each account belongs to exactly one app. The same person may use the same email and username in Merchant and Customer, but those registrations receive different account IDs, passwords, verification state, and sessions. The service does not link accounts or provide SSO.

Consuming apps call the service over REST from a trusted backend or BFF. App credentials are bound to one registered app. The deployment key is for health checks. The service handles authentication, account credentials, app-local sessions, app-local challenges, and audit/event records. Consuming apps keep their own roles, permissions, and business records.

## Main records

- identity.users stores one app-owned account with app-local unique email and username, verification state, credential version, and deletion state.
- identity.accounts stores the local password credential.
- identity.user_configs stores account status and ban state.
- auth.sessions binds each session to one user and that user's app.
- apps.applications and apps.application_credentials register apps and their single active API key.
- challenges.otp_challenges stores OTP digests. Opaque proof and action tokens live in process memory.
- security stores audit, login, device, lockout, IP, and email-domain security records. events stores app-scoped events and webhook outbox data.

There is no app membership/grant table, policy catalog, per-app policy table, or credential scope table. App ownership on the user row is the isolation boundary.

## Authentication and storage

The NestJS REST API resolves the app from X-App-Id and verifies its active app key from X-API-Key. Identity lookups include the app ID. PostgreSQL transactions protect credential changes, session state, audit records, and domain events. Access tokens use the existing signing keys and JWKS. TypeORM owns the schema; synchronization is disabled.

The current migration files are two ordered baselines for a fresh database. They replace the previous migration history and are not an in-place upgrade. Do not apply them to a database that already ran the old migrations.

## Shared defaults

- Every app-local account must verify its email before sign-in.
- Up to three active sessions per account are retained. A fourth login revokes the least recently refreshed session.
- Access tokens last 15 minutes. Sessions have a seven-day idle window and a 30-day hard lifetime.
- Refresh token rotation and reuse detection remain enabled.
- IP and email-domain security rules remain app-specific.

MFA, passkeys, passwordless sign-in, invitations, security alerts, and SSO are separate follow-on work. No SMTP, SMS, email sender, link builder, or message-delivery module is part of the service.
