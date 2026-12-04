# Bootstrap examples

Bootstrap is split into three commands so apps, app policies, and users can be managed independently. The sample user records use `example.com` addresses and are for local development.

1. Copy `.env.example` to `.env`, set the database connection, and generate the required service secrets.
2. Set `BETTER_AUTH_URL` to the service URL.
3. Put a generated password in each user’s `password` field. Keep real passwords in a private local seed file and out of version control.
4. Apply migrations to a fresh database.
5. Run the commands from the repository root:

```sh
make bootstrap_apps SEED_FILE=docs/examples/bootstrap.apps.example.json
make bootstrap_apps_policies SEED_FILE=docs/examples/bootstrap.apps-policies.example.json
make bootstrap_users SEED_FILE=docs/examples/bootstrap.users.example.json
```

`bootstrap_apps` accepts an array of `{ "name", "clientType", "slug" }` objects. Names and slugs are unique. It creates each app and a starter API credential in one transaction, then prints the app slug and one-time `id.secret`. Save each credential in a private backend secret store. An identical rerun leaves the existing app and credential intact.

`bootstrap_apps_policies` accepts `{ "app_name", "app_slug", "policy" }` entries. Each app name and slug must identify the same registered app. `policy` is an array of `{ "key", "value" }` records. It inserts new policy keys, accepts identical reruns, and rejects conflicting values.

`bootstrap_users` accepts `{ "name", "email", "username", "password", "appsSlugs" }` entries. It creates the Better Auth user and password credential, and grants access only to the listed registered apps. Passwords must be at least eight characters. An empty `appsSlugs` array is valid. Reruns recognize the same seeded identity and add missing grants without resetting passwords or restoring revoked grants.

Existing seeds may keep the `passwordSecret` field temporarily; its value is treated as the literal password and is never looked up as an environment variable. Use `password` in new seed files.

App policy examples use `public` for self-registration, `any` for self-registration and credential-authorized backend account creation, and `disabled` to block self-registration while allowing backend account creation and seed creation. New apps have registration disabled until configured. `account.approval=email_verification` keeps an unverified user's access pending for that app. The consuming backend confirms ownership with the scoped email-verification route before sign-in.

Issue another credential when a consuming backend needs additional scopes:

```sh
make issue-app-credential APP_SLUG=public-ecommerce-web CREDENTIAL_NAME=customer-backend SCOPES=users:create,users:verify-email
```

Credentials are shown once. Use `make revoke-app-credential` with the app slug and credential ID to revoke an active credential.
