# Postman API guide

These files document the client-facing V1 HTTP API for consuming backends. Internal module services, database tables, and developer bootstrap commands are not API endpoints.

## Environment values

| Variable | Example | Purpose |
| --- | --- | --- |
| `baseUrl` | `http://localhost:7000` | Local or deployed service URL. |
| `apiKey` | credential ID and secret | App credential issued for this backend. |
| `serviceApiKey` | value of `API_KEY` in `.env` | Shared service key accepted by `GET /health` and as a `/v1` fallback. |
| `appSlug` | `customer-app` | Registered app slug sent in `X-App-Id`. |
| `userId` | `data.userId` | Stable identity ID. |
| `accessToken` | `data.accessToken` | Signed access token for a protected user session. |
| `refreshToken` | `data.refreshToken` | Signed refresh token for token rotation. |
| `sessionId` | `data.sessionId` | Session identifier returned by login. |

Set `Content-Type: application/json` for requests with JSON bodies. Prefer an app credential as `X-API-Key: {{apiKey}}` with its app slug as `X-App-Id: {{appSlug}}`; the shared service key also works with an active app slug but bypasses per-credential scopes and applies across apps. Protected user-session routes also need `Authorization: Bearer {{accessToken}}`. `GET /.well-known/jwks.json` is public and returns access-token verification keys.

Successful responses use `{ "message": "...", "data": ... }`. Errors include a plain-language `message`, HTTP status, and optional machine-readable `code`.

## Suggested test flow

1. Check `GET {{baseUrl}}/health` with `X-API-Key: {{serviceApiKey}}`.
2. Register with [Registration](./01-registration.md) using an app configured for the chosen registration mode.
3. For an app requiring email verification, have its backend verify ownership and call the scoped email-verification route.
4. Log in using [Authentication](./02-authentication.md), then save `data.accessToken`, `data.refreshToken`, and `data.sessionId`.
5. Try session and app-access routes with the matching app slug and credential.

Issue separate scoped credentials for consuming backends with `make issue-app-credential`. The credential is printed once as `id.secret`; store it in a private secret store. Consuming apps implement their own business roles and authorization.

The server’s Swagger UI is available at `{{baseUrl}}/docs` when `SWAGGER_ENABLED=true`. Better Auth’s internal routes are not mounted.

The supported webhook event names, triggers, and payload fields are listed in [Events and webhook subscriptions](./07-events-and-webhooks.md). Login, registration, and security-rule behavior are covered in [Security controls](./08-security-controls.md). Audit logs, login-attempt records, and security events have no client-facing read endpoints.

## Endpoints

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/health` | Shared health API key |
| GET | `/.well-known/jwks.json` | Public signing keys |
| POST | `/v1/registration/public` | App credential with `users:register` |
| POST | `/v1/registration/internal` | App credential with `users:create` |
| PUT | `/v1/registration/:userId/email-verification` | App credential with `users:verify-email` |
| POST | `/v1/auth/login` | App credential |
| POST | `/v1/auth/verify` | App credential |
| POST | `/v1/auth/refresh` | App credential |
| POST | `/v1/auth/logout` | App credential and access token |
| GET, DELETE | `/v1/sessions` | App credential and access token |
| GET, DELETE | `/v1/sessions/:sessionId` | App credential and access token |
| POST | `/v1/app-access/check` | App credential |

Registration modes and per-app email verification are described in [Registration](./01-registration.md). API credentials can be issued and revoked by developers with the Make targets documented in the repository README.

## Feature notes

Security policies and rules apply to login and both registration routes. They do not add client endpoints for rule management, audit-log queries, or lockout administration.

Identity changes publish app-scoped events and queue matching webhook delivery records. Webhook endpoints and subscriptions are provisioned by developers. Outbound webhook requests and event or delivery query endpoints are not exposed. See [Events and webhook subscriptions](./07-events-and-webhooks.md) for the event catalog and current delivery status.
