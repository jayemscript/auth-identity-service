# Bootstrap examples

Bootstrap is split into three commands so apps, app policies, and users can be managed independently. The sample user records use `example.com` addresses and are for local development.

1. Copy `.env.example` to `.env`, set the database connection, and generate the required service secrets. Challenge flows need a separate `CHALLENGE_SECRET` with at least 32 characters.
2. Set `BETTER_AUTH_URL` to the service URL.
3. Put a generated password in each user’s `password` field. Keep real passwords in a private local seed file and out of version control.
4. Apply migrations to a fresh database.
5. Run the commands from the repository root:

```sh
make bootstrap_apps SEED_FILE=docs/examples/bootstrap.apps.example.json
make bootstrap_apps_policies SEED_FILE=docs/examples/bootstrap.apps-policies.example.json
make bootstrap_users SEED_FILE=docs/examples/bootstrap.users.example.json
```

`bootstrap_apps` accepts an array of `{ "name", "clientType", "slug" }` objects. Names and slugs are unique. It creates each app and a starter API credential in one transaction, then prints the app slug and one-time `id.secret`. Save each credential in a private backend secret store. Every new app gets the same starter scopes, including `users:verify-email`, `users:reset-password`, `users:change-email`, `users:change-username`, `users:delete-account`, and `users:restore-account`.

The S01 migration backfills missing starter scopes only to the uniquely identified original credential for each active app when that credential is active and unexpired. It matches the app slug, `${slug}-bootstrap` name, and app/credential creation timestamp. A `bootstrap_apps` rerun uses the same rule and adds only missing scope rows. Credential IDs, secrets, expiry, and revocation status remain unchanged; separately issued credentials keep their assigned scopes.

`bootstrap_apps_policies` accepts `{ "app_name", "app_slug", "policy" }` entries. Each app name and slug must identify the same registered app. `policy` is an array of `{ "key", "value" }` records. It inserts new policy keys, accepts identical reruns, and rejects conflicting values. Plan the app slug and policy values before using the app; app records and inserted policy entries are immutable.

`bootstrap_users` accepts `{ "name", "email", "username", "password", "appsSlugs" }` entries. It creates the Better Auth user and password credential, and grants access only to the listed registered apps. Passwords must be at least eight characters. An empty `appsSlugs` array is valid. Reruns recognize the same seeded identity and add missing grants without resetting passwords or restoring revoked grants.

Existing seeds may keep the `passwordSecret` field temporarily; its value is treated as the literal password and is never looked up as an environment variable. Use `password` in new seed files.

App policies control session limits and whether sign-in requires email verification through `account.approval`. S01 challenge methods and expiry are defined in the service's typed registry. Use `email_verification.mode=managed` to opt an app into managed email-verification challenges. In external mode, `email_verification.required=true` requires the registration caller to attest the matching verified email. This setting becomes the `account.approval=email_verification` fallback only when no explicit `account.approval` value exists. Set `identity.management=true` on exactly one app to designate the app allowed to reset passwords, change email or username, and delete accounts. Set `account.allow_reregistration=true` only when the app may recover an identity after user-requested deletion. These policies default to external verification, no identity-management authority, and no self-deletion recovery. See the [S01 Postman walkthrough](../challenges/S01-identity-challenges.md).

New bootstrap credentials receive the same starter scope list for every app. The S01 migration backfills missing scopes to eligible original bootstrap credentials, and rerunning `bootstrap_apps` adds any remaining missing starter scopes without changing credential IDs, secrets, expiry, or status. Credentials created separately retain their explicit scopes.

Import [`postman/S01-simple-challenges.postman_collection.json`](../../postman/S01-simple-challenges.postman_collection.json) to simulate challenge issue, proof verification, and apply using Postman alone. The issue response contains the proof and selected recipient for the trusted app caller. No email provider or callback server is needed for this test.

Issue another credential when a consuming backend needs additional scopes:

```sh
make issue-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_NAME=customer-backend SCOPES=users:create,users:verify-email
```

Credentials are shown once. Use `make revoke-app-credential` with the app slug and credential ID to revoke an active credential.
