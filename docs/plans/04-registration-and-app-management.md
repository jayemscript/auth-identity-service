# V1 registration and app access

## Registration

- `POST /v1/registration` creates the Better Auth identity and app grant atomically. It accepts `users:register` or `users:create`; the consuming backend handles its own RBAC decision.
- `account.approval=auto_approve` allows login after creation without email proof. `email_verification` requires confirmation on the app grant before login. A consuming backend confirms ownership with `PUT /v1/registration/{userId}/email-verification` and a credential scoped `users:verify-email`. Verification is scoped to that app and requires an active grant and a normalized matching email. Inline `verifiedEmail` proof uses the same scope and checks.
- Accounts created through this endpoint that have never signed in are soft-deleted after one year. Existing and CLI-seeded accounts are not eligible for this cleanup.
- Registration and user bootstrap grant access only to the specified app slugs. Existing identities require an explicit grant for each additional app. Duplicate identity attempts return `409` and create no extra grant.

## App access and credentials

Each consuming backend should use an app-bound credential from `apps.application_credentials`, sent as `X-API-Key: <credential-id>.<secret>` with its `X-App-Id`. Store only a SHA-256 hash of the secret, return the value once at issuance, and check credential scopes in the API key guard. The shared `API_KEY` remains the `/health` key and is also accepted as a service-wide `/v1` fallback when paired with an active app slug; it bypasses per-credential scopes. `issue-app-credential` and `revoke-app-credential` remain supported developer commands. Credential scopes authorize calls to this identity service and do not represent business roles.

App records and app policies are deployment-owned. The three bootstrap commands separately register apps and starter credentials, add policies, and create users with explicit app grants. App names and slugs are unique; app records remain append-only. Policy values are catalog-validated and immutable after insertion.

`POST /v1/app-access/check` accepts a user ID from an authenticated backend and returns access for the calling app based on current account eligibility and grant state. The consumer handles authorization for its business actions. Unknown or disabled apps are rejected before the check.
