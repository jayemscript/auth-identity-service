# V1 implementation order and checklist

## Implementation and verification

1. Apply the migration that makes policies app-owned and removes project settings and service-level user roles. Verify it on a fresh database and exercise legacy policy normalization.
2. Implement transactional app registration and starter credential issuance, app policy seeding, and user seeding as three independent commands. Verify idempotent reruns, rollback after failed batches, and one-time credential output.
3. Implement unified registration, app-scoped email verification, and soft-delete retention. Cover either accepted registration scope, pending grants, sign-in eligibility, verification isolation, first-login tracking, and safe cleanup of never-used new registrations.
4. Keep login, online token verification, refresh, and self-service session operations app-scoped. Cover token type, app binding, idle and hard expiration, refresh reuse, concurrent logins, and database errors.
5. Remove SuperAdmin and `/v1/admin` routes and service-level role checks. Keep app access checks and consumer-owned roles.

## V1 done when

- [ ] A fresh deployment runs the migration chain, registers apps, adds policies, and seeds only the named users and grants.
- [ ] App and policy bootstrap reruns preserve existing values. User reruns preserve passwords and revoked grants while adding missing app grants.
- [ ] Every registered app can create accounts through the single registration route, with credential scope and `account.approval` controlling access and sign-in.
- [ ] Apps requiring email verification keep user grants pending until that app's backend verifies the matching email.
- [ ] A consuming backend logs in and receives access and refresh tokens. Online verification and refresh use current session, account, app, and grant state.
- [ ] Consumers can list and revoke their own app sessions and check a user's grant for their app.
- [ ] There are no service-level roles, SuperAdmin account, project settings table, or `/v1/admin` endpoints.
- [ ] API credentials can be issued with explicit scopes and revoked by the developer CLI.
- [ ] Scheduled retention sets `deleted_at` and never physically removes retained records.
