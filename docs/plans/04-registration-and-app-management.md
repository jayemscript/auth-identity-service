# Registration and app management

## Registration

POST /v1/registration creates a new account under the app selected by X-App-Id. The active credential for that app is required. Registration creates a globally unique user ID, app-local email/username, a separate password credential, and account settings. The account starts with unverified email and cannot sign in until its email-verification challenge is applied.

The same email and username can register in a second app. This creates a second identity; it does not attach another app to an existing identity. Duplicate email or username within one app returns a conflict. Inline verifiedEmail attestations are rejected.

PUT /v1/registration/{userId}/email-verification applies an action token obtained through the issue → verify → apply challenge flow. The user ID and app credential must match the account that issued the challenge.

## App registration and keys

bootstrap_apps registers immutable app name, slug, and client type values and creates the first app key. Each app has one active key at a time. Run make issue-app-credential APP_SLUG=<slug> to atomically replace it; the command prints the new secret once. The deployment health key is not accepted on /v1.

bootstrap_users may list multiple app slugs for one seed entry. It creates separate account rows and credentials in each listed app. Use separate seed entries if those local accounts need different passwords or account details. No per-app membership rows, policies, or credential scopes are created.

## Security boundaries

App ownership is enforced in identity queries and database constraints. Password reset, email and username changes, deletion, recovery, and session revocation affect only the app-local account. IP and email-domain security rules remain separate for each app. Business roles and permissions stay in each consuming app.
