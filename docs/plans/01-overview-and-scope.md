# V1 overview and scope

## Service boundary

Deploy one NestJS service and PostgreSQL database per consuming project. A deployment has one pool of identities and can serve multiple registered apps. One user account can sign in to any app for which the user has an active grant. Better Auth owns password credentials, email/password authentication, username sign-in, PostgreSQL user and session records, and ES256 access-token signing with JWKS. NestJS owns the service-to-service API, app-bound credentials and scopes, app grants, eligibility checks, and rotating HS256 refresh tokens. Consuming backends call NestJS over private REST and link their own records to the stable user ID.

Each consuming app owns its roles and business authorization. This service does not create a SuperAdmin or provide admin APIs, role management, or app administration routes.

## Implementation structure

- `identity.users`, `identity.accounts`, `identity.user_configs`, and `identity.user_application_access` store identities and app grants. `auth.sessions`, `auth.verifications`, and `auth.jwks` store authentication state. `apps.applications`, `apps.application_credentials`, and `apps.application_policy_entries` store the app registry, backend credentials, and app policies. `system.policy_definitions` and `system.policy_allowed_values` hold the policy catalog.
- App records are deployment-owned and append-only. Register apps and grant users access with the bootstrap commands. Never rename or delete a registered app.
- Policies resolve from app entries and catalog defaults. There are no project-wide policy settings.
- Public and backend account creation automatically grant access only to the app that handled the request. User bootstrap grants access only to the listed apps. A grant is an app-level boundary, not a business role.
- Better Auth uses PostgreSQL, the username plugin, and Argon2id password callbacks. Its user writes and V1 grants use the same TypeORM transaction. Migrations own the schema with synchronization disabled.
- Keep controller, service, repository, and mapper responsibilities separate. Reuse account, token, and session checks so protected routes enforce consistent rules.
- Keep the TypeORM data source default schema as `public` and migration history in `public.migrations`. Explicitly qualify domain schemas. Run migrations one file per transaction with reversible `up` and `down` operations.

## Scope and later versions

V1 excludes service-level RBAC, SuperAdmin accounts, admin APIs, security-rule APIs, webhook endpoints, dashboards, SSO, OIDC, and enterprise identity providers. The service handles authentication and app access grants only. Consuming apps authorize business roles and permissions. Future sign-in methods include magic links, passkeys, OAuth, and native device authentication. Security-rule and webhook provisioning remain developer-managed.
