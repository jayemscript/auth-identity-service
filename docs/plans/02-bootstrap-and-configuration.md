# Bootstrap and configuration

## Bootstrap

Use two transactional commands:

1. bootstrap_apps registers the app and creates its first API credential.
2. bootstrap_users creates one independent user account for each slug in appsSlugs.

If a person needs a different password or account details in each app, use separate seed entries. Bootstrap reruns preserve existing account credentials and do not add app memberships because accounts belong to exactly one app. There is no policy seed or scope setup.

The Make targets accept seed files, for example:

~~~sh
make bootstrap_apps SEED_FILE=docs/examples/bootstrap.apps.example.json
make bootstrap_users SEED_FILE=docs/examples/bootstrap.users.example.json
~~~

Use private seed files for real passwords and keep them out of version control.

## App credentials

Each registered app has one active credential. make issue-app-credential APP_SLUG=merchant creates a replacement in a transaction and revokes the old key before commit. The new id.secret value is printed once after commit. If the command fails, the transaction rolls back and the old key stays active. Separately issued credentials do not exist in this model.

Send the registered app slug in X-App-Id and its active credential in X-API-Key. The deployment API_KEY is reserved for /health and is rejected on /v1.

## Environment settings

BETTER_AUTH_SECRET protects the signing setup, JWT_SECRET signs refresh tokens, API_KEY protects the health endpoint, LOGIN_SUBJECT_HMAC_SECRET protects login-subject digests, and CHALLENGE_SECRET keys challenge proof digests. Database settings configure PostgreSQL. Redis is optional for rate-limit counters; the challenge module does not use Redis.

## Persistence

The app ownership column on identity.users is required. App-local unique constraints allow a repeated email or username across different apps while rejecting duplicates in one app. Email verification and soft deletion are stored directly on that local user. Session and OTP records have composite app/user foreign keys. Application records remain append-only.

The repository contains two fresh-database baseline migrations. They replace the old migration chain and cannot upgrade a database that has already applied the earlier chain. Create a fresh database before using these baselines.
