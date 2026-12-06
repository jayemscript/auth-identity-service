# Auth and Identity Service

**Version:** v1.0.7 · **License:** MIT

One API for authentication and identity across your apps. This headless service manages app-local accounts, sign-in, sessions, and app credentials, using PostgreSQL for storage and TypeORM for data access. Each account belongs to one app, so matching emails and usernames in different apps remain independent. There are no per-app policy entries or per-credential operation scopes. Bring your own frontend and keep business roles and permissions in each app.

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
