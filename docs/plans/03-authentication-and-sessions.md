# Authentication and sessions

## App-local sign-in

POST /v1/auth/login authenticates an email or username and password against the account owned by the app identified through X-App-Id. The same identifier in another app resolves to a different account. Unknown, deleted, banned, unverified, or bad-password accounts do not authenticate. Email verification is required for every app-local user.

Every session stores both user ID and application ID. Access tokens identify the app audience and the user subject; the service verifies current account and session state for online checks. JWKS supports access-token signature verification by REST clients and BFFs. Refresh tokens rotate, and reuse of an old generation revokes the affected session.

## Shared session defaults

- Three active sessions per account.
- On a fourth login, revoke the active session with the oldest last refresh time (or creation time if never refreshed).
- Access-token lifetime: 15 minutes.
- Idle session lifetime: seven days, extended by successful refresh.
- Hard session lifetime: 30 days from sign-in.
- Refresh token reuse detection: enabled.

These defaults apply uniformly. Apps do not configure policies or session overrides. A session in one app cannot access or revoke sessions in another app because the user IDs and application IDs are app-local and checked together.

## REST routes

The consuming backend uses its app credential for login, verify, refresh, logout, and app-local session management. Protected session routes also require the user's bearer access token. Use the route references in docs/api for request and response examples.
