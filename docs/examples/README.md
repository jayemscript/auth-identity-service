# Bootstrap examples

Register apps and app-local user accounts with two commands. There is no policy seed or credential-scope configuration.

1. Copy .env.example to .env, set the database connection and required secrets. Challenge flows use CHALLENGE_SECRET, a random secret of at least 32 characters.
2. Set BETTER_AUTH_URL to the identity service URL.
3. Put generated passwords in a private seed file and keep real credentials out of version control.
4. Apply the two migration baselines to a fresh database.
5. Run these commands from the repository root:

~~~sh
make bootstrap_apps SEED_FILE=docs/examples/bootstrap.apps.example.json
make bootstrap_users SEED_FILE=docs/examples/bootstrap.users.example.json
~~~

## Apps and app credentials

bootstrap_apps accepts entries with name, clientType, and slug. It creates each app and its first API credential in one transaction, then prints the one-time credential value in id.secret form. Store it in the app backend's private configuration.

Every API call uses that app's slug in X-App-Id and its active credential in X-API-Key. An app key works only for its own app. The shared service key is reserved for health checks and is rejected on /v1.

Each app has one active key. Rotate it with:

~~~sh
make issue-app-credential APP_SLUG=internal-admin
~~~

The command replaces the active key in one transaction and prints the new secret once. The old key stops working when the transaction commits.

## App-local users

bootstrap_users accepts entries with name, email, username, password, and appsSlugs. It creates a separate user ID, password credential, and account configuration for every listed app. The same email and username may therefore be used once in each app with separate passwords.

If the accounts need different passwords, add separate seed entries with the same email and username but different app slugs and passwords. Passwords must have at least eight characters. Rerunning the command recognizes an existing matching app-local account; it does not reset its password.

Bootstrap-created users start with unverified email. Every account must complete the app's email-verification challenge before it can sign in. This is the same issue → verify → apply REST flow that Postman can run. The issue response returns the proof to the trusted caller; this service has no SMTP, SMS, link builder, or message delivery module.

## Security rules and Postman

Per-app IP rules and email-domain rules remain separate security controls. Provision them with the security-rules command and its JSON input; these rules are not account policies.

Import [the S01 Postman collection](../../postman/S01-app-local-challenges.postman_collection.json) to register and verify app-local users, run the challenge flows, and test wrong-app credentials, replay, expiry, and cross-app isolation. No bootstrap user command, BFF, client framework, email provider, callback receiver, or test-only API is required for the API walkthrough.

The examples use generic accounts and are for local development only.
