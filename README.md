# Auth Identity Service

Headless NestJS authentication and identity API for registered applications. Better Auth handles credential accounts and framework sessions. The service issues app-bound tokens, stores app-specific policy and access grants, and verifies backend credentials. Consuming apps own their business roles and authorization.

## Install and configure

Requirements: Node.js, pnpm, and PostgreSQL.

```sh
pnpm install
cp .env.example .env
```

Set the PostgreSQL connection values in `.env` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME`, and `DB_SSL`). Generate real values for `BETTER_AUTH_SECRET`, `JWT_SECRET`, `API_KEY`, and `LOGIN_SUBJECT_HMAC_SECRET` before starting the service. Set `DEVICE_ID_HMAC_SECRET` to a separate generated secret if login requests use `deviceId`. `API_KEY` authorizes `GET /health`; `/v1` routes use app credentials. `DB_ENV=local` is required by the local E2E test safety check.

Generate a separate random `CHALLENGE_PROOF_SECRET` for challenge proof digests. Configure the SMTP variables for the deployment mailbox. Apply database migrations before starting the service.

## Migrate, bootstrap, and run

Apply migrations, then run the three independent bootstrap commands:

```sh
make run_migration
make bootstrap_apps SEED_FILE=docs/examples/bootstrap.apps.example.json
make bootstrap_apps_policies SEED_FILE=docs/examples/bootstrap.apps-policies.example.json
make bootstrap_users SEED_FILE=docs/examples/bootstrap.users.example.json
make dev
```

App bootstrap prints each app slug and its one-time starter credential. Save each `id.secret` value in the consuming backend’s secret store. The apps and policy commands are safe to rerun with identical data. User bootstrap reads each password directly from that user’s `password` field in the seed file. Keep real passwords in a private local seed file and out of version control. See [the bootstrap examples](docs/examples/README.md) for field details and behavior.

Policies are app-owned. New apps default to `registration.mode=disabled` and `account.approval=auto_approve`. Add policy entries with `bootstrap_apps_policies` to enable the registration behavior each app needs.

## Issue a credential for a client backend

Issue another credential when a backend needs different scopes or access such as `users:create` or `users:verify-email`:

```sh
make issue-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_NAME=client-backend SCOPES=auth:login,tokens:verify,tokens:refresh,users:register,sessions:read:self,sessions:revoke:self
```

The command prints the credential once as `<credential-id>.<secret>`. Store it in the backend’s private secret configuration. Revoke it with `make revoke-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_ID=<credential-id>`.

For `/v1` requests, send the app credential as `X-API-Key` and its app slug as `X-App-Id`. The shared `API_KEY` only authorizes `/health`.

## API documentation and tests

The Postman-oriented endpoint guide is in [docs/api/README.md](docs/api/README.md), with request details in the Markdown files in `docs/api/`. Run local end-to-end tests with `make test-e2e`; use `make test-e2e-serial` or `make test-e2e-file FILE=test/e2e/auth-jwks.e2e-spec.ts` to narrow a run. The suite requires `DB_ENV=local`, a local database, migrations, seeded apps, and a running API.

## Security controls and event outbox

Login and both registration routes apply their app’s configured security rules. IP and email-domain rules can allow or block login and registration networks. Failed-password lockouts and other policies are app-scoped. The service records audit and security events internally. Identity and session changes queue webhook deliveries for matching app endpoints. Developers manage rule sets with `make security-rules RULES_FILE=...` and subscriptions with `make webhook-endpoints ENDPOINTS_FILE=...`. See [events and webhooks](docs/api/07-events-and-webhooks.md) and [security controls](docs/api/08-security-controls.md) for current behavior.
