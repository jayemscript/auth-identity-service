# Local API end-to-end tests

The E2E suite calls the already-running local service and PostgreSQL database. Before it connects, it reads `.env` directly and requires `DB_ENV=local`, a loopback `DB_HOST`, local HTTP URLs, and `DB_SSL=false`. Values supplied only through the shell do not override these checks.

## Before running

1. Set `DB_ENV=local` in `.env` and use a local PostgreSQL host.
2. Apply migrations and seed the app fixtures with the three bootstrap commands described in [the examples guide](../docs/examples/README.md).
3. Start the API on the `.env` `PORT` with the `.env` health API key, then confirm `/health` reports ready.

The harness provisions temporary test credentials directly in the local database for the configured public, admin-fixture, and alternate app slugs. It also creates reserved `e2e-*` security, lockout, and event fixture apps with isolated policies, and cleans their mutable test records before a rerun. Test users and credentials are cleaned after each run. Use a disposable local database because the registration, login, session, grant, and user-config paths are exercised against it.

## Commands

```sh
make test-e2e
make test-e2e-serial
make test-e2e-file FILE=test/e2e/auth-jwks.e2e-spec.ts
make test-e2e-safety
```

The full run executes independent API suites with up to three Jest workers. The security-controls suite covers IP and email-domain rules, app-scoped login lockouts, and lockout expiry. The events-outbox suite covers registration and session events, device recognition, pending webhook delivery creation, and app isolation. Unit tests cover case-sensitive event-name validation before writes. Serial mode helps isolate state-sensitive failures, a file run selects one suite, and the safety command tests the environment gate without contacting PostgreSQL or the API.

## Adding coverage

Add a `*.e2e-spec.ts` file under `test/e2e/` and use the shared `api`, `appHeaders`, `uniqueUser`, and database helpers. Track every user created by an API request with `trackUserEmail` and call `cleanupTrackedUsers` in `afterEach`. Include expected responses and rejection cases, and use seeded app slugs or unique test users.
