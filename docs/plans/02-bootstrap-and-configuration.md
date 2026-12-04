# V1 bootstrap and configuration

## Bootstrap

Bootstrap is three independent, transactional commands. `bootstrap_apps` registers app names, client types, and unique slugs, then issues each app a starter credential and prints its one-time secret after commit. `bootstrap_apps_policies` adds catalog-validated policy entries to existing apps. `bootstrap_users` creates Better Auth user and credential records, then grants each user access only to the listed registered apps. Each command accepts its own JSON array through `SEED_FILE`.

App and policy seed reruns accept unchanged values. Conflicting app identity or policy values fail the batch. User bootstrap reads each password directly from its seed entry. A repeated user seed recognizes the existing identity, preserves its password, and inserts any missing grants without reviving revoked grants. Keep real passwords in private local seed files and out of version control.

## Configuration

| Configuration | V1 fields and defaults |
| --- | --- |
| User config | Account status, ban flag and optional expiry, nullable concurrent-session override, creation source, and actor/app identifiers. Email verification state belongs to the app grant. |
| App config | Case-insensitively unique name, unique slug, client type, status, and app-specific policy entries. App rows are appended through bootstrap. |
| Policy catalog | `system.policy_definitions` and `system.policy_allowed_values` define policy types, defaults, and accepted values. Each app may store immutable policy entries in `apps.application_policy_entries`. |
| Deployment settings | `BETTER_AUTH_SECRET` for Better Auth signing and encrypted JWKS private keys, `JWT_SECRET` for HS256 refresh tokens and legacy access verification, and `API_KEY` for `/health` plus the service-wide `/v1` fallback. App credentials authenticate `/v1` consumers with app-specific scopes and are recommended for routine use. Access-token expiration defaults to 900 seconds and refresh lifetime to 2,592,000 seconds. |

Policies resolve from the app's entry, then the catalog default. New apps default to registration disabled and automatic approval. `public` permits self-registration, `any` permits self-registration and credential-authorized backend creation, and `disabled` permits credential-authorized backend creation and seeding while blocking self-registration. When `account.approval` is omitted, `email_verification.required` remains the compatibility fallback. An explicit account approval value takes precedence.

`identity.user_configs` retains account status, ban state, session-limit override, and creation metadata. It has no SuperAdmin or user-creation role fields. Consuming apps own business roles. The service exposes scoped app credentials and user-session APIs, not cross-app administration APIs.

Better Auth maps to `identity.users`, `identity.accounts`, `auth.sessions`, `auth.verifications`, and `auth.jwks`. TypeORM owns these tables and their indexes through reversible migrations. The `apps` schema contains app records, credentials, scopes, and app policy entries. The `system` schema contains the policy catalog and bootstrap run state.

## Consuming-backend configuration

| Backend setting | Purpose |
| --- | --- |
| `AUTH_SERVICE_URL` | Base service URL. |
| `AUTH_SERVICE_HEALTH_URL` | Readiness URL, such as `http://localhost:7000/health`. |
| `AUTH_SERVICE_APP_ID` | Registered app slug sent as `X-App-Id`. |
| `AUTH_SERVICE_INTERNAL_API_KEY` | The service's `API_KEY`, used for `/health` and as a service-wide `/v1` fallback. |
| `AUTH_CREDENTIAL_KEY` | App credential `id.secret`, sent to `/v1` as `X-API-Key`. |
| `AUTH_SERVICE_TIMEOUT_MS` | Backend request timeout in milliseconds. |

Keep consuming-backend credentials server-side and send them over TLS outside local development. `X-App-Id` selects the app whose policy applies. `GET /health` requires the shared API key and reports readiness after at least one active app exists. Business endpoints require an active app and accept either an app-scoped credential or the shared service key; app credentials are recommended because they retain per-app scope and revocation boundaries.
