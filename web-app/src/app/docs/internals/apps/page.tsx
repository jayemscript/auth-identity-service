import type { Metadata } from "next";
import Link from "next/link";

import { ApiModulePagination } from "@/components/site/api-docs";
import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Apps Module Internals",
  description: "Understand how the service stores apps, maps app records, and resolves app-owned policies.",
};

export default function AppsInternalsPage() {
  return (
    <DocsPage
      description="The Apps module supports the other service modules. It stores app records and provides internal policy and mapping helpers."
      title="Apps Module Internals"
    >
      <div className="space-y-10">
        <DocSection title="What this module does">
          <p>The Apps module has no client-facing HTTP controller. Its functions run inside the service when bootstrap commands create app records, or when Auth and Identity need an app's settings. This page describes the implementation so developers can trace those internal calls.</p>
          <p>Apps are registered from the private seed file described in <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/installation">Installation and Setup</Link>. Each app can receive stored policy values with <code>bootstrap_apps_policies</code>. Issue scoped app credentials using the <Link className="underline decoration-primary/50 underline-offset-4 hover:text-foreground" href="/docs/app-credentials">App Credentials</Link> guide.</p>
        </DocSection>

        <DocSection title="Application record and response mapper">
          <p>The TypeORM <code>Application</code> entity represents a registered app with an ID, case-insensitive unique slug, name, client type, status, and creation and update timestamps. The policy entries live in a separate table so stored overrides remain app-owned.</p>
          <p><code>ApplicationMapper.toResponse</code> converts a database row from snake_case to the API DTO's camelCase fields. It passes through stored policy data and uses that policy data as <code>effectivePolicy</code> when the caller did not provide a separately resolved value.</p>
          <CodeBlock label="Application response shape">{"{\n  \"id\": \"application-id\",\n  \"slug\": \"customer-app\",\n  \"name\": \"Customer App\",\n  \"clientType\": \"web\",\n  \"status\": \"active\",\n  \"policy\": {},\n  \"effectivePolicy\": {},\n  \"createdAt\": \"<ISO date-time>\",\n  \"updatedAt\": \"<ISO date-time>\"\n}"}</CodeBlock>
        </DocSection>

        <DocSection title="Policy lookup functions">
          <p>The internal repository exposes three query helpers. <code>findApplicationPolicy</code> returns only the explicit stored entries for one app. <code>findApplicationPolicies</code> loads explicit entries for multiple app IDs and groups them into a map keyed by application ID. An empty ID list returns an empty map.</p>
          <p><code>resolveEffectivePolicy</code> starts with the catalog defaults and overlays stored entries for that app. If the app has no explicit <code>account.approval</code> value and its legacy <code>email_verification.required</code> value is true, the resolver selects <code>email_verification</code> as the approval policy.</p>
          <CodeBlock label="Example policy entries">{"registration.mode = \"public\"\naccount.approval = \"email_verification\""}</CodeBlock>
        </DocSection>

        <DocSection title="How other modules use the result">
          <p>Auth uses effective policies during login and refresh to enforce app-specific approval and session behavior. Identity uses them to decide whether public or backend registration is available. Both read the app selected by <code>X-App-Id</code> through the shared policy resolver.</p>
          <Callout title="Stored and effective policies differ">
            <p>A stored-policy lookup includes only app entries. An effective-policy lookup also contains catalog defaults and compatibility fallback behavior. Runtime modules should use the resolver when they need the value currently in force.</p>
          </Callout>
        </DocSection>

        <ApiModulePagination
          previous={{ title: "Database and ERD Design", href: "/docs/database" }}
          next={{ title: "API Reference", href: "/docs/api" }}
        />
      </div>
    </DocsPage>
  );
}
