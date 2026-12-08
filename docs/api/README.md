# Postman API guide

These files document the client-facing V1 HTTP API for consuming backends. Internal module services, database tables, and developer bootstrap commands are not API endpoints.

## Environment values

| Variable | Example | Purpose |
| --- | --- | --- |
| `baseUrl` | `http://localhost:7000` | Local or deployed service URL. |
| `apiKey` | credential ID and secret | App credential issued for this backend. |
| `serviceApiKey` | value of `API_KEY` in `.env` | Shared service key used only by `GET /health`. |
| `appSlug` | `customer-app` | Registered app slug sent in `X-App-Id`. |
| `userId` | `data.userId` | App-local identity ID. A different app registration gets a different ID. |
| `accessToken` | `data.accessToken` | Signed access token for a protected user session. |
| `refreshToken` | `data.refreshToken` | Signed refresh token for token rotation. |
| `sessionId` | `data.sessionId` | Session identifier returned by login. |

Set `Content-Type: application/json` for requests with JSON bodies. Send the app's active credential as `X-API-Key: {{apiKey}}` with its slug in `X-App-Id: {{appSlug}}`. App credentials have no endpoint scopes and work only for their own app. The shared service key is reserved for `/health` and is rejected on `/v1`. Protected user-session routes also need `Authorization: Bearer {{accessToken}}`. `GET /.well-known/jwks.json` is public and returns access-token verification keys.

Successful responses use `{ "message": "...", "data": ... }`. Errors include a plain-language `message`, HTTP status, and optional machine-readable `code`.

## Suggested test flow

1. Check `GET {{baseUrl}}/health` with `X-API-Key: {{serviceApiKey}}`.
2. Register with [Registration](./01-registration.md). The new account belongs only to the app in `X-App-Id`.
3. Use the email-verification challenge API to verify the account before login. The issue response returns proof to the caller; no service email sender is required for Postman.
4. Log in using [Authentication](./02-authentication.md), then save `data.accessToken`, `data.refreshToken`, and `data.sessionId`.
5. Try session and app-access routes with the matching app slug and credential.

Rotate an app credential with `make issue-app-credential APP_SLUG=<slug>`. The new credential is printed once as `id.secret`; the previous key stops working when the replacement commits. Consuming apps implement their own business roles and authorization.

The server’s Swagger UI is available at `{{baseUrl}}/docs` when `SWAGGER_ENABLED=true`. Better Auth’s internal routes are not mounted.

The supported webhook event names, triggers, and payload fields are listed in [Events and webhook subscriptions](./07-events-and-webhooks.md). Login, registration, and security-rule behavior are covered in [Security controls](./08-security-controls.md). Audit logs, login-attempt records, and security events have no client-facing read endpoints.

## Endpoints

| Method | Path | Auth |
| --- | --- | --- |
| GET | `/health` | Shared health API key |
| GET | `/.well-known/jwks.json` | Public signing keys |
| POST | `/v1/registration` | App credential |
| PUT | `/v1/registration/:userId/email-verification` | App credential |
| POST | `/v1/auth/login` | App credential |
| POST | `/v1/auth/verify` | App credential |
| POST | `/v1/auth/refresh` | App credential |
| POST | `/v1/auth/logout` | App credential and access token |
| GET, DELETE | `/v1/sessions` | App credential and access token |
| GET, DELETE | `/v1/sessions/:sessionId` | App credential and access token |
| POST | `/v1/app-access/check` | App credential |

Per-app email verification is described in [Registration](./01-registration.md). Each account belongs to one app; SSO and account linking are separate future work.

## Feature notes

The service uses shared authentication defaults and retains separate per-app IP and email-domain rules. There are no application policy entries, per-credential scopes, or client endpoints for rule management, audit-log queries, or lockout administration.

Identity changes publish app-scoped events and queue matching webhook delivery records. Webhook endpoints and subscriptions are provisioned by developers. Outbound webhook requests and event or delivery query endpoints are not exposed. See [Events and webhook subscriptions](./07-events-and-webhooks.md) for supported event names and current delivery status.
