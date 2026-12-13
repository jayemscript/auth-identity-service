import type { Metadata } from "next";

import { Callout, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Database and ERD Design",
  description: "See how PostgreSQL keeps each app's accounts, credentials, and sessions independent.",
};

const relationships = [
  ["apps.applications", "identity.users", "application_id"],
  ["identity.users", "identity.accounts", "user_id"],
  ["identity.users", "identity.user_configs", "user_id"],
  ["identity.users", "auth.sessions", "user_id + application_id"],
  ["identity.users", "challenges.otp_challenges", "user_id + application_id"],
  ["identity.users", "auth.mfa_recovery_enrollments", "user_id + application_id"],
  ["identity.users", "auth.mfa_recovery_notifications", "user_id + application_id"],
  ["apps.applications", "auth.phone_registration_challenges", "application_id + phone_number"],
  ["apps.applications", "apps.application_credentials", "application_id"],
];

export default function DatabasePage() {
  return (
    <DocsPage
      description="PostgreSQL stores independent local accounts for each application. TypeORM applies ordered baselines and forward migrations."
      title="Database and ERD Design"
    >
      <div className="space-y-10">
        <DocSection title="How the main records connect">
          <p>Each local user belongs to exactly one application. The application ID is carried through credentials, accounts, sessions, and challenges.</p>
          <figure aria-labelledby="database-diagram-caption" className="my-6 rounded-2xl border border-border bg-card p-4 sm:p-6">
            <div className="space-y-3">
              {relationships.map(([left, join, right]) => (
                <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-center sm:gap-3" key={join}>
                  <span className="min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-center font-mono text-[0.65rem] text-foreground sm:text-xs">{left}</span>
                  <span aria-hidden="true" className="text-center text-primary sm:rotate-0">↔</span>
                  <span className="min-w-0 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-center font-mono text-[0.65rem] text-foreground sm:text-xs">{join}</span>
                  <span aria-hidden="true" className="text-center text-primary">↔</span>
                  <span className="min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-center font-mono text-[0.65rem] text-foreground sm:text-xs">{right}</span>
                </div>
              ))}
            </div>
            <figcaption className="mt-5 border-t border-border pt-4 text-xs leading-6 text-muted-foreground sm:text-sm" id="database-diagram-caption">
              Text equivalent: an application owns local users and its one current API credential. A local user owns a password credential, settings, sessions, and challenge state.
            </figcaption>
          </figure>
        </DocSection>

        <DocSection title="One identity per app">
          <p>`identity.users` stores a local account with its required `application_id`, sign-in method, verification status, and deletion state. Email may be null for phone registration. Email and username are unique within an app, and the login phone has its own app-local unique index, so the same identifiers can exist in separate apps.</p>
          <p>`login_method` selects the contact the service checks before issuing or continuing a session. Email accounts use `email_verified_at`; phone-registration accounts use `login_phone_number` and `login_phone_verified_at`. The profile and SMS MFA phone fields are separate from the login phone.</p>
          <p>`identity.accounts` stores the password credential for that local account. `identity.user_configs` stores its ban and account-status fields. Each account row itself belongs to one app, so no separate membership record is needed.</p>
        </DocSection>

        <DocSection title="Sessions and app credentials">
          <p>`auth.sessions` stores active login sessions and binds each session to its user and application. Access tokens identify the app audience, while session checks consult the database before allowing protected use.</p>
          <p>`apps.application_credentials` stores the current app credential. The one-time secret is hashed. Issuing a replacement revokes the previous key in the same transaction.</p>
        </DocSection>

        <DocSection title="Local sessions and challenges">
          <p>`auth.sessions` references the local user and application. Login, refresh, token verification, and self-service session routes all check the matching application.</p>
          <p>`challenges.otp_challenges` stores OTP digests and account bindings. Token proofs and action tokens remain in process memory. Email verification is recorded on the app-local user.</p>
          <p>`auth.phone_registration_challenges` stores SMS signup code digests before the user exists. The service returns the proof to the trusted app backend, which owns delivery. Successful code verification and account creation share one transaction.</p>
          <p>Recovery enrollments store a keyed recovery-ID digest, an encrypted temporary TOTP secret, confirmation progress, device binding, attempt count, credential version, and expiry. Recovery notifications remain queued until the app acknowledges delivery. Recovery does not create or return a normal session token.</p>
          <Callout title="Business access stays with the app">
            <p>This service authenticates local accounts. Each consuming app continues to manage its own business roles and permissions.</p>
          </Callout>
        </DocSection>

        <DocSection title="Supporting schemas">
          <p>The migrations also define `security` records for audit, login attempts, lockouts, and app security rules, plus `events` records for app events and webhook subscriptions. The `challenges` schema stores verification and other challenge state.</p>
          <p>Fresh databases apply the baselines and forward migrations in order. Existing databases on the current baseline chain apply later changes with `make run_migration` and do not need rebootstrap.</p>
        </DocSection>
      </div>
    </DocsPage>
  );
}
