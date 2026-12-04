import type { Metadata } from "next";

import { Callout, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Database and ERD Design",
  description: "See how the PostgreSQL schemas connect users, apps, grants, sessions, credentials, and policies.",
};

const relationships = [
  ["identity.users", "identity.user_application_access", "apps.applications"],
  ["identity.users", "auth.sessions", "apps.applications"],
  ["apps.applications", "apps.application_credentials", "apps.application_credential_scopes"],
  ["apps.applications", "apps.application_policy_entries", "system.policy_definitions"],
];

export default function DatabasePage() {
  return (
    <DocsPage
      description="PostgreSQL stores identities and the app-scoped records that decide where a user can sign in. TypeORM runs explicit migrations to evolve that schema."
      title="Database and ERD Design"
    >
      <div className="space-y-10">
        <DocSection title="How the main records connect">
          <p>The diagram shows the service’s core relationships. The names are PostgreSQL schema and table names from the current migration chain.</p>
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
              Text equivalent: users receive app access through grants and may have app-bound sessions. Each registered app owns credentials with scopes and policy entries that reference the shared policy catalog.
            </figcaption>
          </figure>
        </DocSection>

        <DocSection title="Identity and app access">
          <p>`identity.users` stores the person’s shared account. Better Auth account records in `identity.accounts` hold the login provider and password credential. `identity.user_configs` tracks account status and restrictions.</p>
          <p>`identity.user_application_access` grants one user access to one app. It stores the grant’s status and that app’s email-verification timestamp, so proof recorded by one app does not automatically verify another.</p>
        </DocSection>

        <DocSection title="Sessions and app credentials">
          <p>`auth.sessions` stores active login sessions and binds each session to its user and application. Access tokens identify the app audience, while session checks consult the database before allowing protected use.</p>
          <p>`apps.application_credentials` stores an app’s credential record. The one-time secret is hashed, and `apps.application_credential_scopes` lists the operations that credential may call.</p>
        </DocSection>

        <DocSection title="App-owned policies">
          <p>`system.policy_definitions` describes policy keys, defaults, and types. `system.policy_allowed_values` lists accepted catalog values. An app can store immutable overrides in `apps.application_policy_entries`; the effective value comes from that app’s entry or the catalog default.</p>
          <Callout title="The app owns its access rules">
            <p>There is no service-wide role model for consuming apps. Apps keep their business roles and permissions in their own systems.</p>
          </Callout>
        </DocSection>

        <DocSection title="Supporting schemas">
          <p>The migrations also define `security` records for audit, login attempts, lockouts, and app security rules, plus `events` records for app events and webhook subscriptions. The `challenges` schema stores verification and other challenge state.</p>
          <p>Schema changes are recorded in `src/database/migrations` and applied with `make run_migration`.</p>
        </DocSection>
      </div>
    </DocsPage>
  );
}
