# Auth and Identity Service

**Version:** v1.0.11 · **License:** MIT

One REST API for authentication and identity across your apps. This headless service manages app-local accounts, sign-in, sessions, MFA, and app credentials, using PostgreSQL for storage and TypeORM for data access. Each account belongs to one app, so matching emails, usernames, or login phone numbers in different apps remain independent. There are no per-app policy entries or per-credential operation scopes. Bring your own frontend and keep business roles and permissions in each app.

## Sign-in options

- **Email accounts:** Register with `POST /v1/registration`, verify the email through the challenge API, then sign in with email or username and password.
- **Phone accounts:** Request a signup code with `POST /v1/registration/phone/issue`, then verify it and create the account with `POST /v1/registration/phone/complete`. Phone signup does not require an email. Sign in through `POST /v1/auth/login` using the verified E.164 login phone or username and password.
- **Passwordless email sign-in:** Apps can offer email OTP or magic-link proof through the REST challenge endpoints.
- **MFA:** Accounts can enroll TOTP, SMS, and passkeys together, then choose an enrolled method or a single-use backup code at sign-in.

The consuming app owns SMS and email delivery and builds any links. The identity service returns challenge proof to the trusted app backend; it does not connect to a mail or SMS provider. A profile phone or SMS MFA phone is separate from a phone account's login phone.

## Invitation email verification

Use `POST /v1/challenges/invitation` to issue a one-use token proving that an invitee controls the email address for one invitation in one app. Verify it with `POST /v1/challenges/invitation/:challengeId/verify`; no account or user session is needed, so verification can happen before registration. The identity service returns the verified invitation ID and email. The consuming app owns invitation records, links, delivery, registration or sign-in, and any access or membership it grants.

## Quick start

You’ll need Node.js 22 LTS, pnpm 10, PostgreSQL 16 or newer, and Git. GNU Make is optional; install it if you want to use the repository’s `make` shortcuts.

```sh
git clone https://github.com/jayemscript/auth-identity-service.git
cd auth-identity-service
pnpm install
cp .env.example .env
```

Set the PostgreSQL connection and application secrets in `.env`, create the database, then run migrations and seed apps from the repository root. These Node commands work without GNU Make.

```sh
node -r ts-node/register -r tsconfig-paths/register ./node_modules/typeorm/cli.js migration:run -d src/database/data-source.ts
node -r ts-node/register -r tsconfig-paths/register src/modules/system/commands/bootstrap.ts apps docs/examples/bootstrap.apps.example.json
# Optional, when you need seeded user accounts
node -r ts-node/register -r tsconfig-paths/register src/modules/system/commands/bootstrap.ts users docs/examples/bootstrap.users.example.json
pnpm start:dev
```

Seed apps and users with the `apps` and `users` bootstrap commands; there is no separate policy or credential-scope bootstrap step.

## Multi-factor authentication

Before enabling MFA, set `MFA_TOTP_ENCRYPTION_KEY` in `.env` to a stable 32-byte key encoded as 64 hexadecimal characters. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Use the same key on every service instance and keep a protected backup; changing it makes existing TOTP secrets unreadable. Do not commit the generated value.

Passkeys also need `MFA_PASSKEY_APPS_CONFIG`, a JSON object keyed by app slug with that app's relying-party ID and exact browser origins. The trusted app backend owns any OTP delivery: the service returns the SMS proof to that backend and does not connect to an SMS or email provider.

Review the setup, authentication, credential, and database guides in the [`web-app`](web-app) documentation site. Run it locally with `cd web-app && pnpm install && pnpm dev`.

## Repository

- [GitHub repository](https://github.com/jayemscript/auth-identity-service)
- [Changelog](CHANGELOG.md)
- [Security policy](SECURITY.md)
- [Contributing guide](CONTRIBUTING.md)
